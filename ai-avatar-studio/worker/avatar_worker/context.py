"""Stage bookkeeping shared by all job handlers: progress, artifacts (for resume), cancel checks."""
from __future__ import annotations

import shutil
import time
from contextlib import contextmanager
from pathlib import Path

from .db import DB, now_iso
from .errors import JobCanceled


class JobContext:
    def __init__(self, db: DB, job: dict, work_root: Path):
        self.db = db
        self.job = job
        self.id: str = job["id"]
        self.user_id: str = job["user_id"]
        self.payload: dict = job.get("payload") or {}
        self.stages: list[dict] = job.get("stages") or []
        self.artifacts: dict = job.get("artifacts") or {}
        self.dir = work_root / self.id
        self.dir.mkdir(parents=True, exist_ok=True)
        self.gpu_seconds = 0.0

    # ---------------------------------------------------------------- helpers
    def _stage(self, key: str) -> dict:
        for s in self.stages:
            if s["key"] == key:
                return s
        s = {"key": key, "label": key, "status": "pending"}
        self.stages.append(s)
        return s

    def _progress(self) -> int:
        if not self.stages:
            return 0
        done = sum(1 for s in self.stages if s["status"] in ("done", "skipped"))
        running = sum(0.5 for s in self.stages if s["status"] == "running")
        return min(99, int(100 * (done + running) / len(self.stages)))

    def _push(self, **extra) -> None:
        self.db.update_job(self.id, stages=self.stages, progress=self._progress(), artifacts=self.artifacts, **extra)

    def check_canceled(self) -> None:
        if self.db.job_status(self.id) == "canceled":
            raise JobCanceled()

    def is_done(self, key: str) -> bool:
        return self._stage(key)["status"] in ("done", "skipped")

    def path(self, name: str) -> Path:
        return self.dir / name

    def remote(self, name: str) -> str:
        """Storage path for intermediate artifacts of this job (generated bucket, user's folder)."""
        return f"{self.user_id}/jobs/{self.id}/{name}"

    # ---------------------------------------------------------------- stages
    @contextmanager
    def stage(self, key: str, gpu: bool = False):
        """Run a stage. Yields the stage dict; errors mark it failed and propagate."""
        self.check_canceled()
        s = self._stage(key)
        s.update(status="running", started_at=now_iso(), finished_at=None, error=None)
        self._push(stage=key)
        t0 = time.time()
        try:
            yield s
        except JobCanceled:
            raise
        except Exception as e:
            s.update(status="failed", finished_at=now_iso(), error=str(e)[-1500:])
            self._push()
            raise
        else:
            if s["status"] == "running":
                s["status"] = "done"
            s["finished_at"] = now_iso()
            if gpu:
                self.gpu_seconds += time.time() - t0
            self._push()

    def skip(self, key: str, reason: str) -> None:
        s = self._stage(key)
        s.update(status="skipped", detail=reason, started_at=now_iso(), finished_at=now_iso())
        self._push()

    def detail(self, key: str, text: str) -> None:
        self._stage(key)["detail"] = text
        self._push()

    # ---------------------------------------------------------------- artifacts
    def save_artifact(self, name: str, local: Path, key: str | None = None) -> str:
        remote = self.remote(name)
        self.db.upload("generated", remote, local)
        self.artifacts[key or name] = remote
        self._push()
        return remote

    def fetch_artifact(self, key: str, local: Path) -> Path | None:
        remote = self.artifacts.get(key)
        if not remote:
            return None
        if not local.exists():
            self.db.download("generated", remote, local, self.user_id)
        return local

    def cleanup(self, keep_artifacts: bool = False) -> None:
        if not keep_artifacts:
            self.db.remove("generated", [v for v in self.artifacts.values() if isinstance(v, str) and "/jobs/" in v])
        shutil.rmtree(self.dir, ignore_errors=True)
