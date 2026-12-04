"""Word-timed subtitles: Whisper word timestamps aligned to the script text, rendered as ASS."""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Word:
    start: float
    end: float
    text: str


def transcribe_words(wav: Path, language: str, model_size: str = "small") -> list[Word]:
    from faster_whisper import WhisperModel
    try:
        import torch  # noqa: F401
        cuda = torch.cuda.is_available()
    except Exception:
        import ctranslate2
        cuda = ctranslate2.get_cuda_device_count() > 0
    model = WhisperModel(model_size, device="cuda" if cuda else "cpu", compute_type="float16" if cuda else "int8")
    # Decode with FFmpeg ourselves (16 kHz mono float32) so PyAV version changes can't break transcription.
    import subprocess
    import numpy as np
    from .ffmpeg import FFMPEG
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", str(wav), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                         capture_output=True, check=True).stdout
    pcm = np.frombuffer(raw, dtype=np.float32)
    segments, _ = model.transcribe(pcm, language=language, word_timestamps=True, vad_filter=False, beam_size=5)
    words = [Word(float(w.start), float(w.end), w.word.strip()) for s in segments for w in (s.words or []) if w.word.strip()]
    return words


def tokenize_script(text: str) -> list[str]:
    return [t for t in re.split(r"\s+", text.strip()) if t]


def align(script: str, words: list[Word], audio_seconds: float) -> tuple[list[Word], bool]:
    """Map each script token to a time span. Uses Whisper timings when available (text always comes from
    the script so spelling is exact); otherwise distributes by character length. Returns (words, estimated)."""
    tokens = tokenize_script(script)
    if not tokens:
        return [], False
    if words:
        n, m = len(tokens), len(words)
        out = []
        for i, tok in enumerate(tokens):
            a = words[min(m - 1, int(i * m / n))]
            b = words[min(m - 1, max(int((i + 1) * m / n) - 1, int(i * m / n)))]
            out.append(Word(a.start, max(b.end, a.start + 0.05), tok))
        for i in range(1, len(out)):  # monotonic, no overlaps
            if out[i].start < out[i - 1].end:
                out[i].start = out[i - 1].end
                out[i].end = max(out[i].end, out[i].start + 0.05)
        return out, False
    lengths = [len(t) + 1 for t in tokens]
    total = sum(lengths)
    speech = max(audio_seconds - 0.4, 0.5)
    t, out = 0.0, []
    for tok, ln in zip(tokens, lengths):
        d = speech * ln / total
        out.append(Word(t, t + d, tok))
        t += d
    return out, True


def _ass_time(t: float) -> str:
    t = max(0.0, t)
    cs = int(round(t * 100))
    return f"{cs // 360000}:{(cs // 6000) % 60:02d}:{(cs // 100) % 60:02d}.{cs % 100:02d}"


def _ass_color(hex_rgb: str, alpha: int = 0) -> str:
    h = hex_rgb.lstrip("#")
    return f"&H{alpha:02X}{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def _esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace("{", "(").replace("}", ")")


def group_words(words: list[Word], max_words: int) -> list[list[Word]]:
    groups, cur = [], []
    for w in words:
        cur.append(w)
        if len(cur) >= max_words or re.search(r"[.!?।,;:]$", w.text):
            groups.append(cur)
            cur = []
    if cur:
        groups.append(cur)
    return groups


def build_ass(words: list[Word], s: dict, width: int, height: int) -> str:
    scale = min(width, height) / 1080
    size = max(14, round(s.get("font_size", 58) * scale))
    middle = s.get("position") == "middle"
    style = s.get("style", "highlight")
    primary = _ass_color(s.get("color", "#FFFFFF"))
    border_style, outline, shadow, back = (3, max(2, round(10 * scale)), 0, "&H70000000") if style == "bold" else (1, max(2, round(4 * scale)), 1, "&H80000000")
    margin_v = 0 if middle else round(height * 0.14)
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Noto Sans,{size},{primary},{primary},&H00000000,{back},1,0,0,0,100,100,0,0,{border_style},{outline},{shadow},{5 if middle else 2},{round(width * 0.08)},{round(width * 0.08)},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    hi = _ass_color(s.get("highlight_color", "#FFB347"))
    lines = []
    for g in group_words(words, int(s.get("max_words", 4))):
        g_end = g[-1].end + 0.15
        if style == "highlight":
            for i, w in enumerate(g):
                end = g[i + 1].start if i + 1 < len(g) else g_end
                parts = [(f"{{\\c{hi}\\fscx108\\fscy108}}{_esc(x.text)}{{\\r}}" if j == i else _esc(x.text)) for j, x in enumerate(g)]
                lines.append(f"Dialogue: 0,{_ass_time(w.start)},{_ass_time(end)},Cap,,0,0,0,,{' '.join(parts)}")
        else:
            lines.append(f"Dialogue: 0,{_ass_time(g[0].start)},{_ass_time(g_end)},Cap,,0,0,0,,{_esc(' '.join(x.text for x in g))}")
    return header + "\n".join(lines) + "\n"
