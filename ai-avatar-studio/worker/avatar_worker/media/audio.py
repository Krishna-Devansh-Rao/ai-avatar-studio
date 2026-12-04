"""Voice post-processing: chunk joining, cleaning, speed, loudness."""
from __future__ import annotations

from pathlib import Path

from . import ffmpeg as ff


def clean_reference(src: Path, dest: Path, max_seconds: float = 25.0) -> Path:
    """Mono 24 kHz WAV, high-pass, trimmed silence, loudness-normalised. Used as the cloning reference."""
    ff.run([
        "-i", src, "-ac", "1", "-ar", "24000",
        "-af", ("highpass=f=70,"
                "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.2,"
                "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.3,areverse,"
                "loudnorm=I=-20:TP=-2:LRA=11"),
        "-t", str(max_seconds), dest,
    ], "cleaning the voice sample")
    return dest


def concat_with_pauses(parts: list[tuple[Path, float]], dest: Path, sample_rate: int = 24000) -> Path:
    """Concatenate WAV chunks, inserting the given pause (seconds) after each."""
    inputs, filters, labels = [], [], []
    for i, (p, pause) in enumerate(parts):
        inputs += ["-i", p]
        filters.append(f"[{i}:a]aresample={sample_rate},aformat=channel_layouts=mono,apad=pad_dur={max(pause, 0):.3f}[a{i}]")
        labels.append(f"[a{i}]")
    filters.append(f"{''.join(labels)}concat=n={len(parts)}:v=0:a=1[out]")
    ff.run([*inputs, "-filter_complex", ";".join(filters), "-map", "[out]", "-ar", str(sample_rate), dest], "joining voice chunks")
    return dest


def finalize_voice(src: Path, dest: Path, speed: float) -> Path:
    """Apply speed (pitch-preserving atempo), trim edges, normalise to -16 LUFS, 16 kHz-safe 48 kHz WAV."""
    speed = max(0.5, min(2.0, speed))
    chain = [f"atempo={speed:.3f}"] if abs(speed - 1) > 0.01 else []
    chain += ["silenceremove=start_periods=1:start_threshold=-50dB",
              "areverse", "silenceremove=start_periods=1:start_threshold=-50dB", "areverse",
              "apad=pad_dur=0.35", "loudnorm=I=-16:TP=-1.5:LRA=11"]
    ff.run(["-i", src, "-af", ",".join(chain), "-ac", "1", "-ar", "48000", dest], "finalizing the voice track")
    return dest
