"""Script → final MP4. Every stage stores its output as an artifact so a retry resumes where it failed."""
from __future__ import annotations

import json
from pathlib import Path

from ..context import JobContext
from ..db import download_url, now_iso
from ..engines import lipsync_engine, tts_engine
from ..errors import WorkerError
from ..media import audio, compose, ffmpeg as ff, subtitles
from ..media.segment import composite, ensure_models, face_center
from ..text import WHISPER_LANG, chunk_script, clean_script, synthesis_params

SEGMENT_SECONDS = 30.0  # lip-sync in ≤30 s pieces: bounded RAM/VRAM and finer-grained resume


def _load(ctx: JobContext) -> dict:
    db = ctx.db
    project = db.owned("video_projects", ctx.payload.get("project_id"), ctx.user_id)
    script = db.owned("scripts", project["script_id"], ctx.user_id)
    avatar = db.owned("avatar_profiles", project["avatar_id"], ctx.user_id)
    voice = db.owned("voice_profiles", project["voice_id"], ctx.user_id)
    background = db.owned("backgrounds", project["background_id"], ctx.user_id) if project.get("background_id") else None
    broll = db.sb.table("broll_assets").select("*").eq("project_id", project["id"]).eq("user_id", ctx.user_id) \
        .not_.is_("start_sec", "null").order("start_sec").execute().data or []
    if avatar["status"] != "ready" or not avatar.get("base_video_path"):
        raise WorkerError(f"Avatar '{avatar['name']}' is not ready (status: {avatar['status']}). Rebuild it in My Avatar.")
    if voice["status"] != "ready":
        raise WorkerError(f"Voice '{voice['name']}' is not verified (status: {voice['status']}).")
    return {"project": project, "script": script, "avatar": avatar, "voice": voice, "background": background, "broll": broll}


def _suffix(path: str, default: str = "") -> str:
    tail = path.rsplit("/", 1)[-1].split("?")[0]
    return "." + tail.rsplit(".", 1)[-1].lower() if "." in tail else default


def _user_file(ctx: JobContext, path: str | None, name: str) -> Path | None:
    if not path:
        return None
    return ctx.db.download("uploads", path, ctx.path(name + _suffix(path)), ctx.user_id)


def run(ctx: JobContext, cfg) -> dict:
    db = ctx.db
    d = _load(ctx)
    project, voice, avatar = d["project"], d["voice"], d["avatar"]
    st: dict = {**project["settings"]}
    W, H = compose.canvas(st.get("aspect", "9:16"), int(st.get("resolution", 1080)))
    lang = st.get("language", "en")

    if not ctx.artifacts.get("generation_id"):
        gen = db.insert("video_generations", {
            "user_id": ctx.user_id, "project_id": project["id"], "job_id": ctx.id, "status": "processing",
            "settings_snapshot": {"settings": st, "avatar_id": avatar["id"], "voice_id": voice["id"],
                                  "background_id": project.get("background_id"), "script": d["script"]["body"]},
        })
        ctx.artifacts["generation_id"] = gen["id"]
    gen_id = ctx.artifacts["generation_id"]
    db.update("video_projects", project["id"], status="processing")

    # 1 ── Preparing script
    with ctx.stage("prepare_script") as s:
        text = clean_script(d["script"]["body"])
        if len(text.split()) < 3:
            raise WorkerError("Script is too short.")
        chunks = chunk_script(text)
        s["detail"] = f"{len(text.split())} words in {len(chunks)} synthesis chunk(s) · {W}×{H}"

    # 2 ── Generating voice
    voice_wav = ctx.path("voice.wav")
    if ctx.is_done("generate_voice") and ctx.fetch_artifact("voice", voice_wav):
        pass
    else:
        with ctx.stage("generate_voice", gpu=True) as s:
            engine = tts_engine(voice["provider"], cfg)
            ref = None
            if voice["provider"] in ("chatterbox", "indicf5"):
                ref = db.download("generated", voice["provider_voice_id"], ctx.path("reference.wav"), ctx.user_id)
            params = synthesis_params(voice.get("settings") or {}, st.get("style", "professional"), st.get("emotion", "neutral"))
            out_dir = ctx.path("tts")
            out_dir.mkdir(exist_ok=True)
            wavs = engine.synthesize([c for c, _ in chunks], ref, voice.get("sample_transcript"), lang, params, out_dir,
                                     voice.get("provider_voice_id") if voice["provider"] == "elevenlabs" else None)
            joined = audio.concat_with_pauses(list(zip(wavs, [p for _, p in chunks])), ctx.path("voice_raw.wav"))
            speed = float(st.get("speed", 1.0)) * float((voice.get("settings") or {}).get("speed", 1.0))
            audio.finalize_voice(joined, voice_wav, speed)
            ctx.save_artifact("voice.wav", voice_wav, "voice")
            if voice["provider"] == "elevenlabs":
                db.log_usage(ctx.user_id, ctx.id, "elevenlabs", "tts", len(text), "characters")
            s["detail"] = f"{ff.duration(voice_wav):.1f}s of speech · expressiveness {params['exaggeration']} · pacing {params['cfg_weight']}"
    audio_len = ff.duration(voice_wav)

    # 3 ── Processing avatar
    driving = ctx.path("driving.mp4")
    with ctx.stage("process_avatar") as s:
        base = db.download("generated", avatar["base_video_path"], ctx.path("base.mp4"), ctx.user_id)
        compose.loop_to(base, driving, audio_len + 0.2)
        s["detail"] = f"Base clip looped to {audio_len:.1f}s"

    # 4 ── Lip synchronization (segmented)
    lips = ctx.path("lipsync.mp4")
    if ctx.is_done("lip_sync") and ctx.fetch_artifact("lipsync", lips):
        pass
    else:
        with ctx.stage("lip_sync", gpu=True) as s:
            engine = lipsync_engine(avatar["provider"], cfg)
            n = max(1, int(-(-audio_len // SEGMENT_SECONDS)))
            parts = []
            for k in range(n):
                ctx.check_canceled()
                key = f"lipsync_{k}"
                part = ctx.path(f"lips_{k}.mp4")
                if ctx.fetch_artifact(key, part):
                    parts.append(part)
                    continue
                t0, t1 = k * SEGMENT_SECONDS, min(audio_len, (k + 1) * SEGMENT_SECONDS)
                seg_v, seg_a = ctx.path(f"drv_{k}.mp4"), ctx.path(f"aud_{k}.wav")
                ff.run(["-ss", f"{t0:.3f}", "-i", driving, "-t", f"{t1 - t0:.3f}", "-an", *ff.H264, seg_v], "cutting the driving video")
                ff.run(["-ss", f"{t0:.3f}", "-i", voice_wav, "-t", f"{t1 - t0:.3f}", "-ac", "1", "-ar", "16000", seg_a], "cutting the audio")
                ctx.detail("lip_sync", f"Segment {k + 1}/{n} with {engine.name}")
                engine.run(seg_v, seg_a, part, ctx.dir)
                ctx.save_artifact(f"lipsync_{k}.mp4", part, key)
                parts.append(part)
            # Join video segments and lay the clean master voice track back on top.
            inputs = sum((["-i", p] for p in parts), [])
            graph = "".join(f"[{i}:v]fps=25,setsar=1[v{i}];" for i in range(len(parts))) + \
                "".join(f"[v{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=0[v]"
            ff.run([*inputs, "-i", voice_wav, "-filter_complex", graph, "-map", "[v]", "-map", f"{len(parts)}:a",
                    *ff.H264, *ff.AAC, "-shortest", lips], "joining lip-synced segments")
            ctx.save_artifact("lipsync.mp4", lips, "lipsync")
            # Segment artifacts are superseded by the joined file.
            stale = [ctx.artifacts.pop(f"lipsync_{k}") for k in range(n) if f"lipsync_{k}" in ctx.artifacts]
            db.remove("generated", stale)
            s["detail"] = f"{n} segment(s) · {engine.name}"

    models = ensure_models(cfg.models_dir)

    # 5 ── Rendering (framing to aspect ratio)
    framed = ctx.path("framed.mp4")
    with ctx.stage("render_video") as s:
        fc = face_center(lips, models)
        pad = None
        if d["background"]:
            pad = "0x" + st.get("chroma_color", "#00B140").lstrip("#") if st.get("keying") == "chroma" else "black"
        compose.frame_to_canvas(lips, framed, W, H, fc, pad)
        s["detail"] = f"{st.get('aspect')} · {W}×{H}" + ("" if fc else " · face not found, centre crop")

    # 6 ── Background
    current = framed
    bg = d["background"]
    if not bg:
        ctx.skip("apply_background", "Original background kept")
    else:
        with ctx.stage("apply_background") as s:
            if bg["kind"] == "color":
                spec = {"kind": "color", "color": bg["color"]}
            elif bg["source"] == "upload":
                spec = {"kind": bg["kind"], "path": db.download("backgrounds", bg["storage_path"], ctx.path("bg_src" + _suffix(bg["storage_path"])), ctx.user_id)}
            else:
                spec = {"kind": bg["kind"], "path": download_url(bg["remote_url"], ctx.path("bg_src" + _suffix(bg["remote_url"], ".mp4" if bg["kind"] == "video" else ".jpg")))}
            out = ctx.path("bg.mp4")
            mode = st.get("keying", "segmentation")
            composite(current, out, spec, mode, models, st.get("chroma_color", "#00B140"),
                      on_progress=lambda f: ctx.detail("apply_background", f"Compositing {int(f * 100)}%"))
            current = out
            s["detail"] = f"{bg['name']} · {'MediaPipe segmentation' if mode == 'segmentation' else 'green-screen key'}"

    # 7 ── Subtitles
    subs = st.get("subtitles") or {}
    if not subs.get("enabled"):
        ctx.skip("add_subtitles", "Subtitles off")
    else:
        with ctx.stage("add_subtitles", gpu=True) as s:
            words = subtitles.transcribe_words(voice_wav, WHISPER_LANG[lang], cfg.whisper_model)
            aligned, estimated = subtitles.align(text, words, audio_len)
            ass = ctx.path("subs.ass")
            ass.write_text(subtitles.build_ass(aligned, subs, W, H), encoding="utf-8")
            out = ctx.path("subbed.mp4")
            compose.burn_subtitles(current, ass, out)
            current = out
            s["detail"] = f"{len(aligned)} words" + (" · timings estimated (Whisper found no words)" if estimated else " · Whisper word timings")

    # 8 ── Finalize
    with ctx.stage("finalize") as s:
        broll = []
        for i, b in enumerate(d["broll"]):
            p = (db.download("uploads", b["storage_path"], ctx.path(f"broll_{i}" + _suffix(b["storage_path"])), ctx.user_id) if b["source"] == "upload"
                 else download_url(b["remote_url"], ctx.path(f"broll_{i}.mp4")))
            broll.append({"path": p, "start": float(b["start_sec"]), "duration": float(b["duration_sec"] or 3)})
        logo = _user_file(ctx, st.get("logo_path"), "logo")
        music = _user_file(ctx, st.get("music_path"), "music")
        intro = _user_file(ctx, st.get("intro_path"), "intro")
        outro = _user_file(ctx, st.get("outro_path"), "outro")
        mixed = compose.finalize(current, ctx.path("mixed.mp4"), W, H, broll=broll, logo=logo,
                                 logo_position=st.get("logo_position", "top-right"), watermark=st.get("watermark_text", ""),
                                 watermark_opacity=float(st.get("watermark_opacity", 0.5)), music=music,
                                 music_volume=float(st.get("music_volume", 0.12)), voice_volume=float(st.get("voice_volume", 1.0)),
                                 work=ctx.dir)
        final = compose.add_intro_outro(mixed, ctx.path("final.mp4"), W, H, intro, outro)
        thumb = compose.thumbnail(final, ctx.path("thumb.jpg"), min(1.0, ff.duration(final) / 3))
        out_remote = f"{ctx.user_id}/videos/{project['id']}/{gen_id}.mp4"
        thumb_remote = f"{ctx.user_id}/videos/{project['id']}/{gen_id}.jpg"
        db.upload("generated", out_remote, final, "video/mp4")
        db.upload("generated", thumb_remote, thumb, "image/jpeg")
        fw, fh, _ = ff.video_size(final)
        fdur = ff.duration(final)
        db.update("video_generations", gen_id, status="completed", output_path=out_remote, thumbnail_path=thumb_remote,
                  duration_sec=round(fdur, 2), width=fw, height=fh)
        db.update("video_projects", project["id"], status="completed")
        s["detail"] = f"{fw}×{fh} · {fdur:.1f}s · {final.stat().st_size / 1048576:.1f} MB"
    return {"generation_id": gen_id, "output_path": out_remote, "finished_at": now_iso(),
            "settings": json.loads(json.dumps(st))}


def on_fail(ctx: JobContext, message: str) -> None:
    db = ctx.db
    gid = ctx.artifacts.get("generation_id")
    if gid:
        db.update("video_generations", gid, status="failed")
    pid = ctx.payload.get("project_id")
    if pid:
        db.sb.table("video_projects").update({"status": "failed"}).eq("id", pid).eq("user_id", ctx.user_id).execute()
