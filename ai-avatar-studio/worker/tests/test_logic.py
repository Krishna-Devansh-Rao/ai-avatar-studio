"""Unit tests for worker logic that doesn't need a GPU or Supabase. Run: python -m tests.test_logic"""
from __future__ import annotations

import tempfile
from pathlib import Path

from avatar_worker import main as worker_main
from avatar_worker.context import JobContext
from avatar_worker.errors import RecoverableError, WorkerError
from avatar_worker.media import subtitles
from avatar_worker.text import chunk_script, synthesis_params


class FakeDB:
    def __init__(self):
        self.updates: list[dict] = []
        self.status = "running"
        self.removed: list[str] = []
        self.usage: list[tuple] = []

    def update_job(self, job_id, **f):
        self.updates.append(f)
        if "status" in f:
            self.status = f["status"]

    def job_status(self, job_id):
        return self.status

    def upload(self, bucket, path, src, ct=None):
        return path

    def remove(self, bucket, paths):
        self.removed += paths

    def log_usage(self, *a, **k):
        self.usage.append(a)


def job(stages=("a", "b", "c"), attempts=1):
    return {"id": "j1", "user_id": "u1", "type": "fake", "attempts": attempts, "max_attempts": 3, "payload": {},
            "stages": [{"key": k, "label": k, "status": "pending"} for k in stages], "artifacts": {}}


class Cfg:
    work_dir = Path(tempfile.mkdtemp())
    gpu_cost_per_hour = 0.0


def test_text():
    c = chunk_script("One. Two two two! " + "Long sentence, " * 30 + "end.\nNew paragraph here.")
    assert all(len(t) <= 240 for t, _ in c), [len(t) for t, _ in c]
    assert c[-1][1] == 0.0
    p = synthesis_params({"exaggeration": 1.1, "cfg_weight": 0.1}, "energetic", "excited")
    assert p["exaggeration"] == 1.2 and p["cfg_weight"] == 0.1  # clamped


def test_subtitles():
    words = [subtitles.Word(i * 0.5, i * 0.5 + 0.4, f"w{i}") for i in range(10)]
    al, est = subtitles.align("नमस्ते दोस्तों, आज हम digital twin बनाएंगे।", words, 5.0)
    assert not est and al[0].text == "नमस्ते" and all(al[i].start >= al[i - 1].end - 1e-9 for i in range(1, len(al)))
    ass = subtitles.build_ass(al, {"style": "highlight", "max_words": 3, "font_size": 58, "color": "#FFFFFF",
                                   "highlight_color": "#FFB347", "position": "bottom"}, 1080, 1920)
    assert "PlayResY: 1920" in ass and "&H0047B3FF" in ass and ass.count("Dialogue:") == len(al)
    _, est2 = subtitles.align("a b c", [], 3.0)
    assert est2


def test_stage_flow_success_and_resume():
    db = FakeDB()
    ctx = JobContext(db, job(), Cfg.work_dir)
    with ctx.stage("a"):
        pass
    ctx.skip("b", "not needed")
    assert ctx.is_done("a") and ctx.is_done("b") and not ctx.is_done("c")
    assert db.updates[-1]["progress"] == 66


def test_process_failure_and_recoverable():
    class Ok:
        @staticmethod
        def run(ctx, cfg):
            with ctx.stage("a"):
                pass
            return {"ok": True}

        @staticmethod
        def on_fail(ctx, m):
            raise AssertionError("should not be called")

    class Bad:
        failed_with = None

        @staticmethod
        def run(ctx, cfg):
            with ctx.stage("a"):
                raise WorkerError("No face was detected")

        @staticmethod
        def on_fail(ctx, m):
            Bad.failed_with = m

    class Flaky:
        @staticmethod
        def run(ctx, cfg):
            with ctx.stage("a"):
                raise RecoverableError("storage 503")

        @staticmethod
        def on_fail(ctx, m):
            pass

    worker_main.HANDLERS["fake"] = Ok
    db = FakeDB()
    worker_main.process(db, Cfg, job())
    assert db.status == "succeeded" and db.updates[-1]["progress"] == 100

    worker_main.HANDLERS["fake"] = Bad
    db = FakeDB()
    worker_main.process(db, Cfg, job())
    assert db.status == "failed" and "No face" in db.updates[-1]["error"] and Bad.failed_with
    assert db.updates[-1]["stages"][0]["status"] == "failed"

    worker_main.HANDLERS["fake"] = Flaky
    worker_main.time.sleep = lambda s: None
    db = FakeDB()
    worker_main.process(db, Cfg, job(attempts=1))
    assert db.status == "queued" and db.updates[-1]["stages"][0]["status"] == "pending"
    db = FakeDB()
    worker_main.process(db, Cfg, job(attempts=3))
    assert db.status == "failed"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("✓", name)
    print("ALL LOGIC TESTS PASSED")
