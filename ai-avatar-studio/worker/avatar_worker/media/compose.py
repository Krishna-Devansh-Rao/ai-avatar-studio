"""Framing, looping, subtitles burn-in and the final export graph (B-roll, logo, watermark, music, intro/outro)."""
from __future__ import annotations

from pathlib import Path

from ..errors import WorkerError
from . import ffmpeg as ff

FPS = 25


def canvas(aspect: str, resolution: int) -> tuple[int, int]:
    short = 1080 if resolution >= 1080 else 720
    long_ = 1920 if short == 1080 else 1280
    return {"9:16": (short, long_), "16:9": (long_, short), "1:1": (short, short)}[aspect]


def _even(x: float) -> int:
    return max(2, int(round(x / 2)) * 2)


def normalize_footage(src: Path, dest: Path, start: float | None = None, end: float | None = None) -> Path:
    """Constant 25 fps, H.264, short side ≤1080 px, no audio. Used for the avatar base clip."""
    args: list = []
    if start is not None:
        args += ["-ss", f"{start:.3f}"]
    args += ["-i", src]
    if end is not None and start is not None:
        args += ["-t", f"{max(0.5, end - start):.3f}"]
    vf = ("scale='if(lt(iw,ih),min(1080,iw),-2)':'if(lt(iw,ih),-2,min(1080,ih))':flags=lanczos,"
          f"scale=trunc(iw/2)*2:trunc(ih/2)*2,fps={FPS},setsar=1")
    ff.run([*args, "-vf", vf, "-an", *ff.H264, dest], "normalizing footage")
    return dest


def concat_segments(parts: list[Path], dest: Path) -> Path:
    if len(parts) == 1:
        parts[0].replace(dest)
        return dest
    inputs = sum((["-i", p] for p in parts), [])
    graph = "".join(f"[{i}:v]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=0[v]"
    ff.run([*inputs, "-filter_complex", graph, "-map", "[v]", *ff.H264, dest], "joining best segments")
    return dest


def pingpong(src: Path, dest: Path) -> Path:
    """forward + reversed → seamless loop with no jump cut."""
    ff.run(["-i", src, "-filter_complex", "[0:v]split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0[v]",
            "-map", "[v]", *ff.H264, dest], "building the seamless avatar loop")
    return dest


def photo_clip(img: Path, dest: Path, seconds: float = 8.0) -> Path:
    ff.run(["-loop", "1", "-i", img, "-t", f"{seconds}",
            "-vf", f"scale='min(1080,iw)':-2:flags=lanczos,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps={FPS},format=yuv420p",
            *ff.H264, dest], "turning the photo into a clip")
    return dest


def loop_to(src: Path, dest: Path, seconds: float) -> Path:
    ff.run(["-stream_loop", "-1", "-i", src, "-t", f"{seconds:.3f}", "-an", *ff.H264, dest], "looping the avatar to the voice length")
    return dest


def frame_to_canvas(src: Path, dest: Path, W: int, H: int, face: tuple[float, float, float] | None,
                    pad_for_background: str | None = None) -> Path:
    """Fit the presenter into the output canvas.

    cover   – scale to fill and crop so the face sits centred at ~36% from the top (default).
    contain – when a background replacement follows and the source is much taller than the canvas
              (portrait footage → 16:9), keep the whole upper body and pad; the padding is replaced by
              the new background in the compositing stage. `pad_for_background` is the pad colour.
    """
    w, h, _ = ff.video_size(src)
    src_ratio, dst_ratio = w / h, W / H
    if pad_for_background and dst_ratio / src_ratio > 1.3:
        sh = H
        sw = _even(w * H / h)
        cx = face[0] if face else 0.5
        x = int(min(max(W / 2 - cx * sw, 0), W - sw))
        vf = (f"scale={sw}:{sh}:flags=lanczos,pad={W}:{H}:{x}:0:color={pad_for_background},setsar=1,fps={FPS}")
    else:
        s = max(W / w, H / h)
        # Zoom in a little when the face is small (wide shot) so the presenter fills the frame.
        if face and face[2] * h * s < H * 0.16:
            s *= min(1.6, (H * 0.16) / max(face[2] * h * s, 1))
        sw, sh = _even(w * s), _even(h * s)
        cx, cy = (face[0], face[1]) if face else (0.5, 0.4)
        x = int(min(max(cx * sw - W / 2, 0), sw - W))
        y = int(min(max(cy * sh - H * 0.36, 0), sh - H))
        vf = f"scale={sw}:{sh}:flags=lanczos,crop={W}:{H}:{x}:{y},setsar=1,fps={FPS}"
    ff.run(["-i", src, "-vf", vf, "-map", "0:v", "-map", "0:a?", *ff.H264, *ff.AAC, dest],
           "framing the video for the chosen aspect ratio")
    return dest


def burn_subtitles(src: Path, ass: Path, dest: Path, fonts_dir: Path | None = None) -> Path:
    p = str(ass).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
    vf = f"subtitles='{p}'" + (f":fontsdir='{fonts_dir}'" if fonts_dir else "")
    ff.run(["-i", src, "-vf", vf, "-map", "0:v", "-map", "0:a?", *ff.H264, "-c:a", "copy", dest], "burning in subtitles")
    return dest


def finalize(main: Path, dest: Path, W: int, H: int, *, broll: list[dict], logo: Path | None, logo_position: str,
             watermark: str, watermark_opacity: float, music: Path | None, music_volume: float, voice_volume: float,
             work: Path) -> Path:
    """B-roll cutaways, logo, watermark, voice/music mix. Audio of the main video is always kept."""
    dur = ff.duration(main)
    inputs: list = ["-i", main]
    fg: list[str] = []
    cur = "[0:v]"
    idx = 1
    for k, b in enumerate(broll):
        start, length = float(b["start"]), float(b["duration"])
        if start >= dur:
            continue
        length = min(length, dur - start)
        inputs += ["-stream_loop", "-1", "-t", f"{length:.3f}", "-i", b["path"]]
        fg.append(f"[{idx}:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,fps={FPS},"
                  f"format=yuv420p,setpts=PTS-STARTPTS+{start:.3f}/TB[b{k}]")
        fg.append(f"{cur}[b{k}]overlay=eof_action=pass:enable='between(t,{start:.3f},{start + length:.3f})'[vb{k}]")
        cur = f"[vb{k}]"
        idx += 1
    if logo:
        inputs += ["-i", logo]
        lw = _even(min(W, H) * 0.16)
        m = round(min(W, H) * 0.045)
        pos = {"top-left": f"{m}:{m}", "top-right": f"W-w-{m}:{m}", "bottom-left": f"{m}:H-h-{m}", "bottom-right": f"W-w-{m}:H-h-{m}"}[logo_position]
        fg.append(f"[{idx}:v]scale={lw}:-1,format=rgba[lg]")
        fg.append(f"{cur}[lg]overlay={pos}[vl]")
        cur = "[vl]"
        idx += 1
    if watermark.strip():
        tf = work / "watermark.txt"
        tf.write_text(watermark.strip(), encoding="utf-8")
        fs = round(min(W, H) * 0.028)
        m = round(min(W, H) * 0.04)
        tfp = str(tf).replace(":", "\\:")
        fg.append(f"{cur}drawtext=textfile='{tfp}':fontcolor=white@{watermark_opacity:.2f}:fontsize={fs}:"
                  f"shadowcolor=black@{watermark_opacity * 0.6:.2f}:shadowx=2:shadowy=2:x=w-tw-{m}:y=h-th-{m}[vw]")
        cur = "[vw]"
    fg.append(f"{cur}format=yuv420p[vout]")

    if music:
        inputs += ["-stream_loop", "-1", "-i", music]
        fade = max(0.0, dur - 2.0)
        fg.append(f"[0:a]volume={voice_volume:.3f},aresample=48000,asplit=2[va][vsc]")
        fg.append(f"[{idx}:a]aresample=48000,volume={music_volume:.3f},atrim=0:{dur:.3f},afade=t=out:st={fade:.3f}:d=2[mu]")
        fg.append("[mu][vsc]sidechaincompress=threshold=0.04:ratio=5:attack=20:release=400[duck]")
        fg.append("[va][duck]amix=inputs=2:duration=first:normalize=0[aout]")
    else:
        fg.append(f"[0:a]volume={voice_volume:.3f},aresample=48000[aout]")

    ff.run([*inputs, "-filter_complex", ";".join(fg), "-map", "[vout]", "-map", "[aout]",
            "-t", f"{dur:.3f}", "-r", str(FPS), *ff.H264, *ff.AAC, dest], "compositing B-roll, branding and audio")
    return dest


def add_intro_outro(main: Path, dest: Path, W: int, H: int, intro: Path | None, outro: Path | None) -> Path:
    clips = [c for c in (intro, main, outro) if c]
    if len(clips) == 1:
        main.replace(dest)
        return dest
    inputs, fg, labels = [], [], ""
    for i, c in enumerate(clips):
        inputs += ["-i", c]
        fg.append(f"[{i}:v]scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=black,"
                  f"setsar=1,fps={FPS},format=yuv420p[v{i}]")
        if ff.has_audio(c):
            fg.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo[a{i}]")
        else:
            d = ff.duration(c)
            fg.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{d:.3f}[a{i}]")
        labels += f"[v{i}][a{i}]"
    fg.append(f"{labels}concat=n={len(clips)}:v=1:a=1[v][a]")
    ff.run([*inputs, "-filter_complex", ";".join(fg), "-map", "[v]", "-map", "[a]", *ff.H264, *ff.AAC, dest],
           "adding intro/outro")
    return dest


def thumbnail(src: Path, dest: Path, at: float = 1.0) -> Path:
    ff.run(["-ss", f"{at:.2f}", "-i", src, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "3", dest], "creating thumbnail")
    if not dest.exists():
        raise WorkerError("Thumbnail was not created")
    return dest
