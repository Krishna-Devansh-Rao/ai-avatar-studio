"""Thin, strict FFmpeg/FFprobe wrappers. Failures raise WorkerError with the tail of stderr."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from ..errors import WorkerError

FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"


def run(args: list[str], what: str, timeout: int = 3600) -> None:
    cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *map(str, args)]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired as e:
        raise WorkerError(f"FFmpeg timed out while {what}") from e
    if p.returncode != 0:
        raise WorkerError(f"FFmpeg failed while {what}:\n{p.stderr.strip()[-1200:]}")


def probe(path: Path) -> dict:
    p = subprocess.run([FFPROBE, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                       capture_output=True, text=True)
    if p.returncode != 0:
        raise WorkerError(f"Could not read media file {path.name}: {p.stderr.strip()[-400:]}")
    return json.loads(p.stdout)


def duration(path: Path) -> float:
    info = probe(path)
    d = info.get("format", {}).get("duration")
    if d is None:
        d = max((float(s.get("duration", 0)) for s in info.get("streams", [])), default=0)
    return float(d)


def video_size(path: Path) -> tuple[int, int, float]:
    for s in probe(path)["streams"]:
        if s.get("codec_type") == "video":
            num, den = (s.get("avg_frame_rate") or "25/1").split("/")
            fps = float(num) / float(den) if float(den) else 25.0
            w, h = int(s["width"]), int(s["height"])
            rot = int((s.get("tags") or {}).get("rotate", 0) or 0)
            for sd in s.get("side_data_list", []) or []:
                if "rotation" in sd:
                    rot = int(sd["rotation"])
            if abs(rot) in (90, 270):
                w, h = h, w
            return w, h, fps
    raise WorkerError(f"{path.name} has no video stream")


def has_audio(path: Path) -> bool:
    return any(s.get("codec_type") == "audio" for s in probe(path)["streams"])


# Common H.264 output flags. maxrate keeps 60 s of 1080p under Supabase Free's 50 MB cap.
H264 = ["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-maxrate", "5M", "-bufsize", "10M",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
AAC = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
