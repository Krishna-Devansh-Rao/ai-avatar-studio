from __future__ import annotations

from pathlib import Path

from ..errors import WorkerError
from .base import LipSyncEngine, run_python


class LatentSync(LipSyncEngine):
    """ByteDance LatentSync 1.5 (≈8 GB VRAM). Repo pinned to the last 1.5 commit by setup_engines.sh."""
    name = "latentsync"

    @property
    def ckpt(self) -> Path:
        return self.cfg.latentsync_dir / "checkpoints" / "latentsync_unet.pt"

    def check(self) -> dict:
        d = self.cfg.latentsync_dir
        if not d.exists():
            return {"ok": False, "detail": f"repo not found at {d}"}
        if not self.ckpt.exists():
            return {"ok": False, "detail": "checkpoints/latentsync_unet.pt missing"}
        if not Path(self.cfg.latentsync_python).exists():
            return {"ok": False, "detail": "virtualenv missing"}
        return {"ok": True, "detail": f"v1.5 · {self.cfg.latentsync_steps} steps"}

    def run(self, video: Path, audio: Path, out: Path, work: Path) -> Path:
        st = self.check()
        if not st["ok"]:
            raise WorkerError(f"LatentSync is not ready on this worker: {st['detail']}")
        run_python(self.cfg.latentsync_python, [
            "-m", "scripts.inference",
            "--unet_config_path", "configs/unet/stage2.yaml",
            "--inference_ckpt_path", str(self.ckpt),
            "--inference_steps", str(self.cfg.latentsync_steps),
            "--guidance_scale", str(self.cfg.latentsync_guidance),
            "--video_path", str(video.resolve()), "--audio_path", str(audio.resolve()),
            "--video_out_path", str(out.resolve()),
        ], self.cfg.latentsync_dir, "LatentSync lip-sync")
        if not out.exists() or out.stat().st_size < 10_000:
            raise WorkerError("LatentSync finished without writing a video. Check that a face is visible in every frame of the base clip.")
        return out
