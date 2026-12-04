from __future__ import annotations

from pathlib import Path

from ..errors import WorkerError
from .base import TTSEngine, subprocess_tts


class IndicF5TTS(TTSEngine):
    name = "indicf5"

    def check(self) -> dict:
        py = self.cfg.indicf5_python
        if not Path(py).exists():
            return {"ok": False, "detail": f"not installed ({py})"}
        if not self.cfg.hf_token:
            return {"ok": False, "detail": "HF_TOKEN not set (IndicF5 weights are gated on Hugging Face)"}
        return {"ok": True, "detail": "ai4bharat/IndicF5"}

    def prepare_voice(self, reference_wav, transcript, language, work):
        if not transcript or not transcript.strip():
            raise WorkerError("IndicF5 needs the exact transcript of the voice sample.")
        return "reference"

    def synthesize(self, chunks, reference_wav, transcript, language, params, out_dir, voice_id=None):
        if not transcript:
            raise WorkerError("IndicF5 needs the transcript of the voice sample. Add it in Voice Studio and re-verify.")
        outs = [str(out_dir / f"chunk_{i:03d}.wav") for i in range(len(chunks))]
        return subprocess_tts(self.cfg.indicf5_python, "indicf5_tts.py", {
            "texts": chunks, "outputs": outs, "reference": str(reference_wav), "reference_text": transcript,
        }, out_dir, "IndicF5 voice synthesis")
