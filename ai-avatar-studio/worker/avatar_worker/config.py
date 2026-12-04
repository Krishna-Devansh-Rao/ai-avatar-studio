"""Worker configuration. Everything comes from environment variables — no secrets in code."""
from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field
from pathlib import Path


def _env(name: str, default: str | None = None) -> str | None:
    v = os.environ.get(name)
    return v if v not in (None, "") else default


@dataclass
class Config:
    supabase_url: str
    service_key: str
    worker_id: str = field(default_factory=lambda: _env("WORKER_ID", f"worker-{socket.gethostname()[:20]}"))
    work_dir: Path = field(default_factory=lambda: Path(_env("WORK_DIR", "/tmp/avatar-worker")))
    engines_dir: Path = field(default_factory=lambda: Path(_env("ENGINES_DIR", str(Path.home() / "avatar-engines"))))
    poll_seconds: float = float(_env("POLL_SECONDS", "4"))
    job_types: list[str] | None = None

    # Per-engine python interpreters (separate virtualenvs). Defaults match setup_engines.sh.
    chatterbox_python: str = ""
    indicf5_python: str = ""
    latentsync_python: str = ""
    musetalk_python: str = ""
    latentsync_dir: Path = Path()
    musetalk_dir: Path = Path()
    latentsync_steps: int = int(_env("LATENTSYNC_STEPS", "20"))
    latentsync_guidance: float = float(_env("LATENTSYNC_GUIDANCE", "1.5"))
    whisper_model: str = _env("WHISPER_MODEL", "small") or "small"
    elevenlabs_key: str | None = _env("ELEVENLABS_API_KEY")
    gpu_cost_per_hour: float = float(_env("GPU_COST_PER_HOUR", "0"))  # 0 on Kaggle/Colab free tiers
    hf_token: str | None = _env("HF_TOKEN")

    def __post_init__(self) -> None:
        e = self.engines_dir
        self.chatterbox_python = _env("CHATTERBOX_PYTHON", str(e / "venvs/chatterbox/bin/python"))
        self.indicf5_python = _env("INDICF5_PYTHON", str(e / "venvs/indicf5/bin/python"))
        self.latentsync_python = _env("LATENTSYNC_PYTHON", str(e / "venvs/latentsync/bin/python"))
        self.musetalk_python = _env("MUSETALK_PYTHON", str(e / "venvs/musetalk/bin/python"))
        self.latentsync_dir = Path(_env("LATENTSYNC_DIR", str(e / "LatentSync")))
        self.musetalk_dir = Path(_env("MUSETALK_DIR", str(e / "MuseTalk")))
        self.models_dir = Path(_env("MODELS_DIR", str(e / "models")))
        self.work_dir.mkdir(parents=True, exist_ok=True)
        types = _env("JOB_TYPES")
        self.job_types = [t.strip() for t in types.split(",")] if types else None


def load_config() -> Config:
    url, key = _env("SUPABASE_URL"), _env("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SystemExit(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for the worker.\n"
            "The service role key bypasses Row Level Security: keep it ONLY on the worker, never in the web app."
        )
    return Config(supabase_url=url.rstrip("/"), service_key=key)
