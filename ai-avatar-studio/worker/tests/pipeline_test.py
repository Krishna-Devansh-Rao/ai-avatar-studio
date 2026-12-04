"""Offline test of every non-GPU stage of the pipeline on real footage.

Usage:
    python -m tests.pipeline_test <talking_head.mp4> <speech.wav> <out_dir> [broll.mp4]

The lip-sync model is NOT run here (it needs a GPU). The test muxes the looped base clip with the
speech track in its place, so framing, background replacement, subtitles, B-roll, branding, music and
intro/outro are all exercised exactly as in production.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import cv2

from avatar_worker.media import audio, compose, ffmpeg as ff, subtitles
from avatar_worker.media.segment import composite, ensure_models, face_center
from avatar_worker.text import chunk_script, synthesis_params

SCRIPT = ("Hey everyone! Today I want to show you how my digital twin works. "
          "I recorded one short video, cloned my voice, and now I just type a script. "
          "The worker does the rest: voice, lip sync, background, subtitles and export.")


def step(name):
    print(f"── {name}", flush=True)
    return time.time()


def main():
    src, speech, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    broll_src = Path(sys.argv[4]) if len(sys.argv) > 4 else None
    out.mkdir(parents=True, exist_ok=True)
    models = ensure_models(out / "models")
    T = {}

    t = step("text chunking + params")
    chunks = chunk_script(SCRIPT)
    assert chunks and chunks[-1][1] == 0.0, chunks
    p = synthesis_params({"exaggeration": 0.5, "cfg_weight": 0.5}, "energetic", "excited")
    assert p["exaggeration"] > 0.5 and p["cfg_weight"] < 0.5, p
    T["text"] = time.time() - t

    t = step("voice: clean reference, join chunks with pauses, speed + loudness")
    ref = audio.clean_reference(speech, out / "ref.wav")
    assert 3 < ff.duration(ref) <= 20.1, ff.duration(ref)
    a1, a2 = out / "c1.wav", out / "c2.wav"
    ff.run(["-i", speech, "-t", "4", a1], "cut1")
    ff.run(["-ss", "4", "-i", speech, "-t", "5", a2], "cut2")
    joined = audio.concat_with_pauses([(a1, 0.3), (a2, 0.0)], out / "joined.wav")
    voice = audio.finalize_voice(joined, out / "voice.wav", 1.1)
    vlen = ff.duration(voice)
    assert 6 < vlen < 10, vlen
    T["voice"] = time.time() - t

    t = step("avatar base: normalize best segments → concat → ping-pong loop")
    length = ff.duration(src)
    s1 = compose.normalize_footage(src, out / "s1.mp4", 0.3, min(4.0, length / 2))
    s2 = compose.normalize_footage(src, out / "s2.mp4", length / 2, length - 0.3)
    norm = compose.concat_segments([s1, s2], out / "norm.mp4")
    base = compose.pingpong(norm, out / "base.mp4")
    assert abs(ff.duration(base) - 2 * ff.duration(norm)) < 0.3
    fc = face_center(base, models)
    print("   face centre:", fc)
    assert fc is not None, "no face found in sample footage"
    T["avatar"] = time.time() - t

    t = step("driving video looped to voice length (+ stand-in for lip-sync)")
    driving = compose.loop_to(base, out / "driving.mp4", vlen + 0.2)
    lips = out / "lips_standin.mp4"
    ff.run(["-i", driving, "-i", voice, "-map", "0:v", "-map", "1:a", *ff.H264, *ff.AAC, "-shortest", lips], "stand-in mux")
    T["drive"] = time.time() - t

    results = {}
    for aspect in ("9:16", "16:9"):
        W, H = compose.canvas(aspect, 720)
        tag = aspect.replace(":", "x")
        t = step(f"[{aspect}] framing {W}x{H}")
        framed = compose.frame_to_canvas(lips, out / f"framed_{tag}.mp4", W, H, face_center(lips, models), "black")
        assert ff.video_size(framed)[:2] == (W, H)

        t = step(f"[{aspect}] background replacement (MediaPipe segmentation, gradient)")
        bgd = composite(framed, out / f"bg_{tag}.mp4", {"kind": "color", "color": "gradient:#1b1446,#05040f"}, "segmentation", models)
        assert ff.has_audio(bgd)
        T[f"bg_{tag}"] = time.time() - t

        t = step(f"[{aspect}] subtitles (estimated timing path + ASS burn-in)")
        words, est = subtitles.align(SCRIPT, [], vlen)
        assert est and len(words) == len(SCRIPT.split())
        sub = {"enabled": True, "style": "highlight", "font_size": 58, "color": "#FFFFFF", "highlight_color": "#FFB347", "position": "bottom", "max_words": 4}
        ass = out / f"subs_{tag}.ass"
        ass.write_text(subtitles.build_ass(words, sub, W, H), encoding="utf-8")
        subbed = compose.burn_subtitles(bgd, ass, out / f"sub_{tag}.mp4")
        T[f"subs_{tag}"] = time.time() - t

        t = step(f"[{aspect}] finalize: B-roll, logo, watermark, ducked music, intro")
        logo = out / "logo.png"
        img = np.zeros((200, 200, 4), np.uint8)
        cv2.circle(img, (100, 100), 90, (71, 179, 255, 255), -1)
        cv2.imwrite(str(logo), img)
        music = out / "music.mp3"
        ff.run(["-f", "lavfi", "-i", "sine=frequency=220:duration=6", "-ac", "2", music], "music")
        intro = out / "intro.mp4"
        ff.run(["-f", "lavfi", "-i", "testsrc2=s=640x360:d=1.5:r=25", *ff.H264, intro], "intro")
        broll = [{"path": broll_src, "start": 2.0, "duration": 1.5}] if broll_src else []
        mixed = compose.finalize(subbed, out / f"mixed_{tag}.mp4", W, H, broll=broll, logo=logo, logo_position="top-right",
                                 watermark="@yourhandle", watermark_opacity=0.6, music=music, music_volume=0.15,
                                 voice_volume=1.0, work=out)
        final = compose.add_intro_outro(mixed, out / f"final_{tag}.mp4", W, H, intro, None)
        thumb = compose.thumbnail(final, out / f"thumb_{tag}.jpg")
        fw, fh, fps = ff.video_size(final)
        d = ff.duration(final)
        assert (fw, fh) == (W, H) and abs(d - (vlen + 1.5)) < 0.6, (fw, fh, d, vlen)
        T[f"final_{tag}"] = time.time() - t
        results[aspect] = (final, thumb, d, final.stat().st_size)

    print("\nRESULTS")
    for k, (f, th, d, size) in results.items():
        print(f"  {k}: {f.name} {d:.2f}s {size / 1e6:.2f} MB, thumb {th.name}")
    print("TIMINGS", {k: round(v, 1) for k, v in T.items()})
    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
