"""Script preparation: cleanup, chunking for TTS, and style/emotion → synthesis parameters."""
from __future__ import annotations

import re

SENT_END = re.compile(r"(?<=[.!?।])\s+")


def clean_script(text: str) -> str:
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"[​-‏﻿]", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{2,}", "\n", text)
    return text.strip()


def chunk_script(text: str, max_chars: int = 220) -> list[tuple[str, float]]:
    """Split into synthesis chunks with the pause (s) to insert after each."""
    out: list[tuple[str, float]] = []
    for para in [p.strip() for p in text.split("\n") if p.strip()]:
        sentences = [s.strip() for s in SENT_END.split(para) if s.strip()]
        buf = ""
        for s in sentences:
            if len(s) > max_chars:  # split very long sentences on commas
                parts = re.split(r"(?<=[,;:])\s+", s)
                for p in parts:
                    if buf and len(buf) + len(p) + 1 > max_chars:
                        out.append((buf, 0.18))
                        buf = ""
                    buf = f"{buf} {p}".strip()
                continue
            if buf and len(buf) + len(s) + 1 > max_chars:
                out.append((buf, 0.3))
                buf = ""
            buf = f"{buf} {s}".strip()
        if buf:
            out.append((buf, 0.3))
        if out:
            out[-1] = (out[-1][0], 0.55)  # paragraph break
    if out:
        out[-1] = (out[-1][0], 0.0)
    return out


STYLE = {"professional": (-0.05, 0.0), "friendly": (0.05, 0.0), "energetic": (0.15, -0.05), "educational": (0.0, 0.05),
         "storytelling": (0.1, -0.1), "casual": (0.05, -0.05), "serious": (-0.1, 0.05), "conversational": (0.05, -0.05)}
EMOTION = {"neutral": (0.0, 0.0), "happy": (0.1, 0.0), "excited": (0.2, -0.1), "serious": (-0.1, 0.05),
           "curious": (0.05, 0.0), "confident": (0.0, 0.05)}


def synthesis_params(voice_settings: dict, style: str, emotion: str) -> dict:
    e = float(voice_settings.get("exaggeration", 0.5)) + STYLE.get(style, (0, 0))[0] + EMOTION.get(emotion, (0, 0))[0]
    c = float(voice_settings.get("cfg_weight", 0.5)) + STYLE.get(style, (0, 0))[1] + EMOTION.get(emotion, (0, 0))[1]
    return {"exaggeration": round(min(1.2, max(0.25, e)), 3), "cfg_weight": round(min(0.9, max(0.1, c)), 3), "temperature": 0.8}


WHISPER_LANG = {"en": "en", "hi": "hi", "hinglish": "hi"}

PREVIEW_TEXT = {
    "en": "Hi! This is my digital twin speaking. If this sounds like me, my voice profile is ready.",
    "hi": "नमस्ते! यह मेरा डिजिटल ट्विन बोल रहा है। अगर यह मेरी तरह सुनाई देता है, तो मेरी आवाज़ तैयार है।",
    "hinglish": "नमस्ते दोस्तों! यह मेरा digital twin बोल रहा है, और यह बिल्कुल मेरी तरह sound करता है।",
}
