"""Worker loop: heartbeat, claim a job, run its handler, report real status. Run: python -m avatar_worker"""
from __future__ import annotations

import signal
import threading
import time
import traceback

from .config import Config, load_config
from .context import JobContext
from .db import DB, now_iso
from .engines import availability
from .errors import JobCanceled, RecoverableError, WorkerError
from .jobs import avatar_prepare, video, voice_verify
from .media import ffmpeg as ff

HANDLERS = {"avatar_prepare": avatar_prepare, "voice_verify": voice_verify, "video": video}
stop = threading.Event()


def gpu_info() -> dict:
    try:
        import subprocess
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=10).stdout.strip().splitlines()
        if out:
            name, mem = [x.strip() for x in out[0].split(",")]
            return {"gpu": name, "vram_gb": round(int(mem) / 1024, 1)}
    except Exception:
        pass
    return {"gpu": "CPU only (no NVIDIA GPU found)"}


def system_checks(cfg: Config) -> dict:
    engines = availability(cfg)
    try:
        import faster_whisper  # noqa: F401
        engines["whisper"] = {"ok": True, "detail": cfg.whisper_model}
    except Exception as e:
        engines["whisper"] = {"ok": False, "detail": str(e)[:200]}
    try:
        import mediapipe  # noqa: F401
        from .media.segment import ensure_models
        ensure_models(cfg.models_dir)
        engines["segmentation"] = {"ok": True, "detail": "selfie_segmenter"}
    except Exception as e:
        engines["segmentation"] = {"ok": False, "detail": str(e)[:200]}
    try:
        ff.run(["-f", "lavfi", "-i", "nullsrc=s=16x16:d=0.1", "-f", "null", "-"], "self-test")
        engines["ffmpeg"] = {"ok": True, "detail": ff.FFMPEG}
    except Exception as e:
        engines["ffmpeg"] = {"ok": False, "detail": str(e)[:200]}
    return engines


def heartbeat_loop(db: DB, info: dict) -> None:
    while not stop.is_set():
        try:
            db.heartbeat(info)
        except Exception as e:
            print(f"[warn] heartbeat failed: {e}")
        stop.wait(30)


def process(db: DB, cfg: Config, job: dict) -> None:
    handler = HANDLERS.get(job["type"])
    ctx = JobContext(db, job, cfg.work_dir)
    print(f"▶ job {job['id']} ({job['type']}) attempt {job['attempts']}")
    t0 = time.time()
    try:
        if not handler:
            raise WorkerError(f"Unknown job type {job['type']}")
        result = handler.run(ctx, cfg)
        db.update_job(ctx.id, status="succeeded", progress=100, result=result, error=None,
                      finished_at=now_iso(), locked_by=None, stages=ctx.stages, artifacts={})
        ctx.cleanup(keep_artifacts=False)
        print(f"✔ job {job['id']} done in {time.time() - t0:.0f}s")
    except JobCanceled:
        print(f"■ job {job['id']} canceled")
        handler and handler.on_fail(ctx, "Canceled by user")
        ctx.cleanup(keep_artifacts=True)
    except RecoverableError as e:
        retry = job["attempts"] < job.get("max_attempts", 3)
        print(f"↻ job {job['id']} recoverable error ({'retrying' if retry else 'giving up'}): {e}")
        for s in ctx.stages:
            if s["status"] in ("running", "failed"):
                s.update(status="pending" if retry else "failed", error=None if retry else str(e),
                         detail="Temporary error, retrying automatically" if retry else s.get("detail"))
        db.update_job(ctx.id, status="queued" if retry else "failed", error=None if retry else str(e),
                      locked_by=None, stages=ctx.stages, artifacts=ctx.artifacts,
                      finished_at=None if retry else now_iso())
        if not retry and handler:
            handler.on_fail(ctx, str(e))
        ctx.cleanup(keep_artifacts=True)
        if retry:
            time.sleep(10)
    except Exception as e:
        msg = str(e) if isinstance(e, WorkerError) else f"{type(e).__name__}: {e}"
        if not isinstance(e, WorkerError):
            traceback.print_exc()
        print(f"✖ job {job['id']} failed: {msg[:300]}")
        db.update_job(ctx.id, status="failed", error=msg[-2000:], finished_at=now_iso(), locked_by=None,
                      stages=ctx.stages, artifacts=ctx.artifacts)
        if handler:
            try:
                handler.on_fail(ctx, msg)
            except Exception as e2:
                print(f"[warn] on_fail handler error: {e2}")
        ctx.cleanup(keep_artifacts=True)
    finally:
        if ctx.gpu_seconds > 0:
            db.log_usage(ctx.user_id, ctx.id, "gpu_worker", job["type"], ctx.gpu_seconds, "gpu_seconds",
                         ctx.gpu_seconds / 3600 * cfg.gpu_cost_per_hour)


def main() -> None:
    cfg = load_config()
    db = DB(cfg)
    print(f"AI Avatar Studio worker '{cfg.worker_id}' starting…")
    engines = system_checks(cfg)
    for k, v in engines.items():
        print(f"  {'✓' if v['ok'] else '✗'} {k:<13} {v.get('detail', '')}")
    info = {**gpu_info(), "engines": engines, "version": "1.0.0", "started_at": now_iso()}
    threading.Thread(target=heartbeat_loop, args=(db, info), daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    print("Waiting for jobs… (Ctrl+C to stop)")
    while not stop.is_set():
        try:
            job = db.claim()
        except Exception as e:
            print(f"[warn] could not poll the queue: {e}")
            stop.wait(15)
            continue
        if job:
            process(db, cfg, job)
        else:
            stop.wait(cfg.poll_seconds)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        stop.set()
        print("\nWorker stopped.")
