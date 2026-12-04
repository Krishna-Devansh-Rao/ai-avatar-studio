"""Runs inside the Chatterbox virtualenv. Usage: python chatterbox_tts.py job.json"""
import inspect
import json
import sys

import torch
import torchaudio as ta
from chatterbox.mtl_tts import ChatterboxMultilingualTTS

job = json.load(open(sys.argv[1], encoding="utf-8"))
device = "cuda" if torch.cuda.is_available() else "cpu"
kwargs = {"device": device}
if "t3_model" in inspect.signature(ChatterboxMultilingualTTS.from_pretrained).parameters:
    kwargs["t3_model"] = "v3"
model = ChatterboxMultilingualTTS.from_pretrained(**kwargs)
for text, out in zip(job["texts"], job["outputs"]):
    wav = model.generate(text, language_id=job["language"], audio_prompt_path=job["reference"],
                         exaggeration=float(job["exaggeration"]), cfg_weight=float(job["cfg_weight"]),
                         temperature=float(job["temperature"]))
    ta.save(out, wav, model.sr)
    print(f"ok {out}", flush=True)
