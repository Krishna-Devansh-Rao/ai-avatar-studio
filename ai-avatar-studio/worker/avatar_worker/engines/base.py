from __future__ import annotations

import json
import os
import subprocess
from abc import ABC, abstractmethod
from pathlib import Path

from ..config import Config
from ..errors import EngineUnavailable, WorkerError


def run_python(python: str, args: list[str], cwd: Path | None, what: str, timeout: int = 7200, env: dict | None = None) -> str:
    if not Path(python).exists():
        raise EngineUnavailable(f"{what}: interpreter {python} not found. Run setup_engines.sh on the worker.")
    e = {**os.environ, **(env or {}), "PYTHONUNBUFFERED": "1"}
    try:
        p = subprocess.run([python, *args], cwd=str(cwd) if cwd else None, capture_output=True, text=True, timeout=timeout, env=e)
    except subprocess.TimeoutExpired as ex:
        raise WorkerError(f"{what} timed out after {timeout // 60} min") from ex
    if p.returncode != 0:
        tail = (p.stderr or p.stdout).strip()[-1500:]
        if "CUDA out of memory" in tail or "OutOfMemoryError" in tail:
            raise WorkerError(f"{what} ran out of GPU memory. Use a GPU with more VRAM, a shorter script, or MuseTalk.\n{tail[-400:]}")
        raise WorkerError(f"{what} failed:\n{tail}")
    return p.stdout


class TTSEngine(ABC):
    name = "tts"

    def __init__(self, cfg: Config):
        self.cfg = cfg

    @abstractmethod
    def check(self) -> dict: ...

    @abstractmethod
    def prepare_voice(self, reference_wav: Path, transcript: str | None, language: str, work: Path) -> str:
        """Returns a provider voice id (for local engines: the storage key of the prepared reference)."""

    @abstractmethod
    def synthesize(self, chunks: list[str], reference_wav: Path, transcript: str | None, language: str,
                   params: dict, out_dir: Path, voice_id: str | None = None) -> list[Path]: ...


class LipSyncEngine(ABC):
    name = "lipsync"

    def __init__(self, cfg: Config):
        self.cfg = cfg

    @abstractmethod
    def check(self) -> dict: ...

    @abstractmethod
    def run(self, video: Path, audio: Path, out: Path, work: Path) -> Path: ...


def subprocess_tts(python: str, runner: str, job: dict, work: Path, what: str) -> list[Path]:
    spec = work / "tts_job.json"
    spec.write_text(json.dumps(job, ensure_ascii=False), encoding="utf-8")
    runner_path = Path(__file__).resolve().parents[2] / "runners" / runner
    run_python(python, [str(runner_path), str(spec)], None, what)
    outs = [Path(p) for p in job["outputs"]]
    missing = [o.name for o in outs if not o.exists() or o.stat().st_size < 1000]
    if missing:
        raise WorkerError(f"{what} did not produce audio for: {', '.join(missing)}")
    return outs
