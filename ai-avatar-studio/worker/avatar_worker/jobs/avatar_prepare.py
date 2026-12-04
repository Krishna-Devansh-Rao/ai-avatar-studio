"""Builds the avatar base clip: best frontal segments of the training video → normalised → seamless loop."""
from __future__ import annotations

from ..context import JobContext
from ..errors import WorkerError
from ..media import compose, ffmpeg as ff
from ..media.segment import ensure_models, face_center

TARGET_SECONDS = 12.0


def pick_segments(best: list[dict], video_len: float) -> list[tuple[float, float]]:
    segs = sorted(((float(s["start"]), float(s["end"])) for s in best if float(s["end"]) - float(s["start"]) >= 2.0),
                  key=lambda s: s[1] - s[0], reverse=True)
    chosen, total = [], 0.0
    for a, b in segs:
        a, b = a + 0.3, min(b, video_len) - 0.3  # avoid transition frames
        if b - a < 1.5:
            continue
        take = min(b - a, TARGET_SECONDS - total)
        chosen.append((a, a + take))
        total += take
        if total >= TARGET_SECONDS - 0.5:
            break
    return sorted(chosen)


def run(ctx: JobContext, cfg) -> dict:
    db = ctx.db
    avatar = db.owned("avatar_profiles", ctx.payload.get("avatar_id"), ctx.user_id)
    db.update("avatar_profiles", avatar["id"], status="preparing", error=None)
    models = ensure_models(cfg.models_dir)
    normalized = ctx.path("normalized.mp4")

    with ctx.stage("normalize") as s:
        if avatar.get("training_video_path"):
            src = db.download("uploads", avatar["training_video_path"], ctx.path("training_src"), ctx.user_id)
            length = ff.duration(src)
            mp = db.sb.table("motion_profiles").select("best_segments").eq("avatar_id", avatar["id"]).maybe_single().execute()
            best = (mp.data or {}).get("best_segments") if mp else None
            segs = pick_segments(best or [], length)
            if not segs:
                raise WorkerError("No frontal segment of at least 2 seconds was found in the analysis. "
                                  "Re-record facing the camera with your face fully visible, then re-run the analysis.")
            parts = [compose.normalize_footage(src, ctx.path(f"seg{i}.mp4"), a, b) for i, (a, b) in enumerate(segs)]
            compose.concat_segments(parts, normalized)
            s["detail"] = f"{len(segs)} segment(s), {sum(b - a for a, b in segs):.1f}s of frontal footage"
        elif avatar.get("photo_path"):
            img = db.download("uploads", avatar["photo_path"], ctx.path("photo_src." + avatar["photo_path"].rsplit(".", 1)[-1]), ctx.user_id)
            compose.photo_clip(img, normalized, 6.0)
            s["detail"] = "Photo-only mode (static head)"
        else:
            raise WorkerError("Avatar has no training video or photo.")

    with ctx.stage("face_check") as s:
        fc = face_center(normalized, models)
        if not fc:
            raise WorkerError("No face was detected in the avatar footage. Use a well-lit, front-facing video.")
        if fc[2] < 0.08:
            raise WorkerError(f"Your face fills only {fc[2] * 100:.0f}% of the frame height. Move closer to the camera (aim for 20–40%).")
        w, h, _ = ff.video_size(normalized)
        s["detail"] = f"Face at x={fc[0]:.2f}, y={fc[1]:.2f}, height {fc[2] * 100:.0f}% of a {w}×{h} frame"

    with ctx.stage("build_base") as s:
        base = compose.pingpong(normalized, ctx.path("base.mp4"))
        remote = f"{ctx.user_id}/avatars/{avatar['id']}/base.mp4"
        old = avatar.get("base_video_path")
        db.upload("generated", remote, base, "video/mp4")
        if old and old != remote:
            db.remove("generated", [old])
        db.update("avatar_profiles", avatar["id"], base_video_path=remote, provider_avatar_id=remote, status="ready", error=None)
        s["detail"] = f"{ff.duration(base):.1f}s seamless loop"
    return {"avatar_id": avatar["id"], "base_video_path": remote}


def on_fail(ctx: JobContext, message: str) -> None:
    aid = ctx.payload.get("avatar_id")
    if aid:
        ctx.db.sb.table("avatar_profiles").update({"status": "failed", "error": message[:1000]}).eq("id", aid).eq("user_id", ctx.user_id).execute()
