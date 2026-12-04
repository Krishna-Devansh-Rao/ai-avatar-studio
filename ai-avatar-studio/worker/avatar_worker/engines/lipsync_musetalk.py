from __future__ import annotations

import shutil
from pathlib import Path

from ..errors import WorkerError
from .base import LipSyncEngine, run_python


class MuseTalk(LipSyncEngine):
    """Tencent MuseTalk 1.5 — faster than LatentSync, slightly softer mouth detail."""
    name = "musetalk"

    def check(self) -> dict:
        d = self.cfg.musetalk_dir
        if not (d / "models/musetalkV15/unet.pth").exists():
            return {"ok": False, "detail": f"weights missing in {d}/models"}
        if not Path(self.cfg.musetalk_python).exists():
            return {"ok": False, "detail": "virtualenv missing"}
        return {"ok": True, "detail": "v1.5"}

    def run(self, video: Path, audio: Path, out: Path, work: Path) -> Path:
        st = self.check()
        if not st["ok"]:
            raise WorkerError(f"MuseTalk is not ready on this worker: {st['detail']}")
        cfg_file = work / "musetalk.yaml"
        result_dir = work / "musetalk_out"
        cfg_file.write_text(
            f'task_0:\n  video_path: "{video.resolve()}"\n  audio_path: "{audio.resolve()}"\n  result_name: "out.mp4"\n  bbox_shift: 0\n',
            encoding="utf-8")
        ffdir = str(Path(shutil.which("ffmpeg") or "/usr/bin/ffmpeg").parent) + "/"
        d = self.cfg.musetalk_dir
        run_python(self.cfg.musetalk_python, [
            "-m", "scripts.inference", "--inference_config", str(cfg_file), "--result_dir", str(result_dir),
            "--unet_model_path", "models/musetalkV15/unet.pth", "--unet_config", "models/musetalkV15/musetalk.json",
            "--version", "v15", "--ffmpeg_path", ffdir, "--use_float16",
        ], d, "MuseTalk lip-sync")
        produced = result_dir / "v15" / "out.mp4"
        if not produced.exists():
            raise WorkerError("MuseTalk finished without writing a video. Check that a face is visible in the base clip.")
        shutil.move(str(produced), out)
        return out
