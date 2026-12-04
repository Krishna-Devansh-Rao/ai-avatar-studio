from __future__ import annotations

from pathlib import Path

from .base import TTSEngine, run_python, subprocess_tts

LANG = {"en": "en", "hi": "hi", "hinglish": "hi"}


class ChatterboxTTS(TTSEngine):
    name = "chatterbox"

    def check(self) -> dict:
        py = self.cfg.chatterbox_python
        if not Path(py).exists():
            return {"ok": False, "detail": f"not installed ({py})"}
        try:
            run_python(py, ["-c", "import chatterbox, torch; print(torch.cuda.is_available())"], None, "chatterbox check", timeout=120)
            return {"ok": True, "detail": "Multilingual V3"}
        except Exception as e:
            return {"ok": False, "detail": str(e)[-200:]}

    def prepare_voice(self, reference_wav: Path, transcript: str | None, language: str, work: Path) -> str:
        return "reference"  # zero-shot: the cleaned reference wav *is* the voice profile

    def synthesize(self, chunks, reference_wav, transcript, language, params, out_dir, voice_id=None):
        outs = [str(out_dir / f"chunk_{i:03d}.wav") for i in range(len(chunks))]
        return subprocess_tts(self.cfg.chatterbox_python, "chatterbox_tts.py", {
            "texts": chunks, "outputs": outs, "reference": str(reference_wav), "language": LANG[language],
            "exaggeration": params.get("exaggeration", 0.5), "cfg_weight": params.get("cfg_weight", 0.5),
            "temperature": params.get("temperature", 0.8),
        }, out_dir, "Chatterbox voice synthesis")
