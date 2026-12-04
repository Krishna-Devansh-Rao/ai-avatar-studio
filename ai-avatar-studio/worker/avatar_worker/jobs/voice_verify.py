"""Cleans the voice sample, creates the provider voice, and renders a preview with the cloned voice."""
from __future__ import annotations

from ..context import JobContext
from ..engines import tts_engine
from ..errors import WorkerError
from ..media import audio, ffmpeg as ff
from ..text import PREVIEW_TEXT


def run(ctx: JobContext, cfg) -> dict:
    db = ctx.db
    voice = db.owned("voice_profiles", ctx.payload.get("voice_id"), ctx.user_id)
    if not voice.get("consent_confirmed"):
        raise WorkerError("Voice ownership consent is missing.")
    db.update("voice_profiles", voice["id"], status="verifying", error=None)
    engine = tts_engine(voice["provider"], cfg)
    ref = ctx.path("reference.wav")

    with ctx.stage("prepare_sample") as s:
        src = db.download("uploads", voice["sample_path"], ctx.path("sample_src"), ctx.user_id)
        length = ff.duration(src)
        if voice["provider"] == "indicf5" and length > 30:
            raise WorkerError(f"IndicF5 needs a reference of at most 30 s with its exact transcript (yours is {length:.0f}s).")
        audio.clean_reference(src, ref, max_seconds=30 if voice["provider"] == "indicf5" else 20)
        d = ff.duration(ref)
        if d < 4:
            raise WorkerError(f"Only {d:.1f}s of speech remained after removing silence. Record at least 10 seconds of continuous speech.")
        s["detail"] = f"{d:.1f}s clean reference (mono 24 kHz, loudness-normalized)"

    with ctx.stage("clone_voice", gpu=True) as s:
        vid = engine.prepare_voice(ref, voice.get("sample_transcript"), voice["language"], ctx.dir)
        ref_remote = f"{ctx.user_id}/voices/{voice['id']}/reference.wav"
        db.upload("generated", ref_remote, ref, "audio/wav")
        provider_voice_id = ref_remote if vid == "reference" else vid
        s["detail"] = f"{voice['provider']} voice created"

    with ctx.stage("preview", gpu=True) as s:
        text = PREVIEW_TEXT[voice["language"]]
        params = {"exaggeration": voice["settings"].get("exaggeration", 0.5), "cfg_weight": voice["settings"].get("cfg_weight", 0.5)}
        out_dir = ctx.path("tts")
        out_dir.mkdir(exist_ok=True)
        chunks = engine.synthesize([text], ref, voice.get("sample_transcript"), voice["language"], params, out_dir,
                                   None if vid == "reference" else vid)
        prev = ctx.path("preview.m4a")
        ff.run(["-i", chunks[0], "-af", f"atempo={float(voice['settings'].get('speed', 1.0)):.3f},loudnorm=I=-16:TP=-1.5",
                "-c:a", "aac", "-b:a", "160k", prev], "encoding the preview")
        prev_remote = f"{ctx.user_id}/voices/{voice['id']}/preview.m4a"
        db.upload("generated", prev_remote, prev, "audio/mp4")
        db.update("voice_profiles", voice["id"], status="ready", provider_voice_id=provider_voice_id, preview_path=prev_remote, error=None)
        if voice["provider"] == "elevenlabs":
            db.log_usage(ctx.user_id, ctx.id, "elevenlabs", "voice_preview", len(text), "characters")
        s["detail"] = "Listen to the preview in Voice Studio"
    return {"voice_id": voice["id"], "preview_path": prev_remote}


def on_fail(ctx: JobContext, message: str) -> None:
    vid = ctx.payload.get("voice_id")
    if vid:
        ctx.db.sb.table("voice_profiles").update({"status": "failed", "error": message[:1000]}).eq("id", vid).eq("user_id", ctx.user_id).execute()
