"""Runs inside the IndicF5 virtualenv. Usage: python indicf5_tts.py job.json"""
import json
import sys

import numpy as np
import soundfile as sf
from transformers import AutoModel

job = json.load(open(sys.argv[1], encoding="utf-8"))
model = AutoModel.from_pretrained("ai4bharat/IndicF5", trust_remote_code=True)
for text, out in zip(job["texts"], job["outputs"]):
    audio = model(text, ref_audio_path=job["reference"], ref_text=job["reference_text"])
    audio = np.asarray(audio)
    if audio.dtype == np.int16:
        audio = audio.astype(np.float32) / 32768.0
    sf.write(out, audio, samplerate=24000)
    print(f"ok {out}", flush=True)
