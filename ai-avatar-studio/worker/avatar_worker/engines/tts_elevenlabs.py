"""Optional paid provider. Only active when ELEVENLABS_API_KEY is set on the worker."""
from __future__ import annotations

from pathlib import Path

import requests

from ..errors import EngineUnavailable, RecoverableError, WorkerError
from .base import TTSEngine

API = "https://api.elevenlabs.io/v1"


class ElevenLabsTTS(TTSEngine):
    name = "elevenlabs"

    def _key(self) -> str:
        if not self.cfg.elevenlabs_key:
            raise EngineUnavailable("ElevenLabs is not configured: set ELEVENLABS_API_KEY on the worker (paid API).")
        return self.cfg.elevenlabs_key

    def check(self) -> dict:
        if not self.cfg.elevenlabs_key:
            return {"ok": False, "detail": "ELEVENLABS_API_KEY not set (optional)"}
        try:
            r = requests.get(f"{API}/user", headers={"xi-api-key": self.cfg.elevenlabs_key}, timeout=10)
            return {"ok": r.ok, "detail": "connected" if r.ok else f"HTTP {r.status_code}"}
        except requests.RequestException as e:
            return {"ok": False, "detail": str(e)[:200]}

    def _raise(self, r: requests.Response, what: str):
        if r.status_code in (429, 500, 502, 503, 504):
            raise RecoverableError(f"ElevenLabs {what}: HTTP {r.status_code}")
        raise WorkerError(f"ElevenLabs {what} failed: HTTP {r.status_code} {r.text[:300]}")

    def prepare_voice(self, reference_wav: Path, transcript, language, work) -> str:
        with open(reference_wav, "rb") as f:
            r = requests.post(f"{API}/voices/add", headers={"xi-api-key": self._key()},
                              data={"name": f"avatar-studio-{reference_wav.stem}", "remove_background_noise": "true"},
                              files={"files": (reference_wav.name, f, "audio/wav")}, timeout=120)
        if not r.ok:
            self._raise(r, "voice cloning")
        return r.json()["voice_id"]

    def synthesize(self, chunks, reference_wav, transcript, language, params, out_dir, voice_id=None):
        if not voice_id:
            raise WorkerError("This ElevenLabs voice has no voice_id yet. Re-verify it in Voice Studio.")
        outs = []
        for i, text in enumerate(chunks):
            r = requests.post(f"{API}/text-to-speech/{voice_id}?output_format=pcm_24000",
                              headers={"xi-api-key": self._key(), "Content-Type": "application/json"},
                              json={"text": text, "model_id": "eleven_multilingual_v2",
                                    "voice_settings": {"stability": float(params.get("cfg_weight", 0.5)),
                                                       "style": float(params.get("exaggeration", 0.5)) - 0.25,
                                                       "similarity_boost": 0.8}}, timeout=180)
            if not r.ok:
                self._raise(r, "speech")
            raw = out_dir / f"chunk_{i:03d}.pcm"
            raw.write_bytes(r.content)
            wav = out_dir / f"chunk_{i:03d}.wav"
            from ..media import ffmpeg as ff
            ff.run(["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", raw, wav], "converting ElevenLabs audio")
            outs.append(wav)
        return outs
