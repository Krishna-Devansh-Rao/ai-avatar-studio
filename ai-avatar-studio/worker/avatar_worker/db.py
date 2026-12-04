"""Supabase access for the worker (service role). Every query re-checks ownership explicitly."""
from __future__ import annotations

import mimetypes
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from supabase import Client, create_client

from .config import Config
from .errors import RecoverableError, WorkerError


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class DB:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.sb: Client = create_client(cfg.supabase_url, cfg.service_key)

    # ------------------------------------------------------------------ jobs
    def claim(self) -> dict | None:
        res = self.sb.rpc("claim_next_job", {"p_worker_id": self.cfg.worker_id, "p_types": self.cfg.job_types}).execute()
        data = res.data
        if isinstance(data, list):
            data = data[0] if data else None
        if not data or not data.get("id"):
            return None
        return data

    def update_job(self, job_id: str, **fields: Any) -> None:
        self.sb.table("generation_jobs").update(fields).eq("id", job_id).execute()

    def job_status(self, job_id: str) -> str:
        r = self.sb.table("generation_jobs").select("status").eq("id", job_id).single().execute()
        return r.data["status"]

    def heartbeat(self, info: dict) -> None:
        self.sb.table("worker_heartbeats").upsert({"worker_id": self.cfg.worker_id, "last_seen": now_iso(), "info": info}).execute()

    # ------------------------------------------------------------------ rows
    def owned(self, table: str, row_id: str | None, user_id: str, columns: str = "*") -> dict:
        if not row_id:
            raise WorkerError(f"Missing {table} reference")
        r = self.sb.table(table).select(columns).eq("id", row_id).eq("user_id", user_id).maybe_single().execute()
        if not r or not r.data:
            raise WorkerError(f"{table} {row_id} not found for this user")
        return r.data

    def update(self, table: str, row_id: str, **fields: Any) -> None:
        self.sb.table(table).update(fields).eq("id", row_id).execute()

    def insert(self, table: str, row: dict) -> dict:
        return self.sb.table(table).insert(row).execute().data[0]

    def log_usage(self, user_id: str, job_id: str, provider: str, operation: str, units: float, unit_type: str, cost: float = 0.0) -> None:
        try:
            self.sb.table("api_usage").insert({
                "user_id": user_id, "job_id": job_id, "provider": provider, "operation": operation,
                "units": round(units, 3), "unit_type": unit_type, "estimated_cost_usd": round(cost, 5),
            }).execute()
        except Exception as e:  # usage logging must never fail a render
            print(f"[warn] usage log failed: {e}")

    # ------------------------------------------------------------------ storage
    def download(self, bucket: str, path: str, dest: Path, user_id: str | None = None) -> Path:
        if user_id and not path.startswith(f"{user_id}/"):
            raise WorkerError(f"Refusing to read {bucket}/{path}: not in the user's folder")
        signed = self.sb.storage.from_(bucket).create_signed_url(path, 600)
        url = signed.get("signedURL") or signed.get("signedUrl") or signed.get("signed_url")
        if not url:
            raise WorkerError(f"Could not sign {bucket}/{path}: {signed}")
        return download_url(url, dest)

    def upload(self, bucket: str, path: str, src: Path, content_type: str | None = None) -> str:
        size = src.stat().st_size
        if size > 50 * 1024 * 1024:
            raise WorkerError(
                f"Output {src.name} is {size / 1048576:.1f} MB, above Supabase Free's 50 MB per-file limit. "
                "Use 720p, a shorter script, or upgrade Supabase and raise the bucket limit."
            )
        ct = content_type or mimetypes.guess_type(src.name)[0] or "application/octet-stream"
        for attempt in range(3):
            try:
                with open(src, "rb") as f:
                    self.sb.storage.from_(bucket).upload(path, f.read(), {"content-type": ct, "upsert": "true"})
                return path
            except Exception as e:  # storage hiccups are common on free tiers
                if attempt == 2:
                    raise RecoverableError(f"Upload to {bucket}/{path} failed: {e}") from e
                time.sleep(2 * (attempt + 1))
        return path

    def remove(self, bucket: str, paths: list[str]) -> None:
        paths = [p for p in paths if p]
        if paths:
            try:
                self.sb.storage.from_(bucket).remove(paths)
            except Exception as e:
                print(f"[warn] could not remove {paths}: {e}")


def download_url(url: str, dest: Path, timeout: int = 120) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        with requests.get(url, stream=True, timeout=timeout, headers={"User-Agent": "ai-avatar-studio-worker"}) as r:
            if r.status_code >= 500 or r.status_code == 429:
                raise RecoverableError(f"Download failed ({r.status_code}) for {url[:80]}")
            if r.status_code >= 400:
                raise WorkerError(f"Download failed ({r.status_code}) for {url[:80]}")
            with open(dest, "wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
    except requests.RequestException as e:
        raise RecoverableError(f"Network error downloading {url[:80]}: {e}") from e
    return dest
