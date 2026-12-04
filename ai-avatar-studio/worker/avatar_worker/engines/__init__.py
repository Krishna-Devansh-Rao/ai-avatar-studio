"""Provider registry. Each engine is a small class; add a new provider by adding a module and registering it.
The web app only ever sees provider names, so engines can be swapped without touching it."""
from __future__ import annotations

from ..config import Config
from .base import LipSyncEngine, TTSEngine


def tts_engine(name: str, cfg: Config) -> TTSEngine:
    if name == "chatterbox":
        from .tts_chatterbox import ChatterboxTTS
        return ChatterboxTTS(cfg)
    if name == "indicf5":
        from .tts_indicf5 import IndicF5TTS
        return IndicF5TTS(cfg)
    if name == "elevenlabs":
        from .tts_elevenlabs import ElevenLabsTTS
        return ElevenLabsTTS(cfg)
    raise ValueError(f"Unknown TTS provider '{name}'")


def lipsync_engine(name: str, cfg: Config) -> LipSyncEngine:
    if name == "latentsync":
        from .lipsync_latentsync import LatentSync
        return LatentSync(cfg)
    if name == "musetalk":
        from .lipsync_musetalk import MuseTalk
        return MuseTalk(cfg)
    raise ValueError(f"Unknown lip-sync provider '{name}'")


def availability(cfg: Config) -> dict[str, dict]:
    """Cheap checks reported in the heartbeat and shown on the API Settings page."""
    out: dict[str, dict] = {}
    for name in ("chatterbox", "indicf5", "elevenlabs"):
        out[name] = tts_engine(name, cfg).check()
    for name in ("latentsync", "musetalk"):
        out[name] = lipsync_engine(name, cfg).check()
    return out
