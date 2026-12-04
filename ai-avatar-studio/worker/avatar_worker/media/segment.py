"""Person segmentation / chroma key and background compositing (OpenCV + MediaPipe Tasks)."""
from __future__ import annotations

import subprocess
from pathlib import Path

import cv2
import numpy as np

from ..db import download_url
from ..errors import WorkerError
from . import ffmpeg as ff

MODEL_URLS = {
    "selfie_segmenter.tflite": "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
    "blaze_face_short_range.tflite": "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite",
}


def ensure_models(models_dir: Path) -> dict[str, Path]:
    models_dir.mkdir(parents=True, exist_ok=True)
    out = {}
    for name, url in MODEL_URLS.items():
        p = models_dir / name
        if not p.exists() or p.stat().st_size < 1000:
            download_url(url, p)
        out[name] = p
    return out


def _hex_bgr(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return b, g, r


def color_canvas(spec: str, w: int, h: int) -> np.ndarray:
    """'#RRGGBB' or 'gradient:#A,#B' (top-left → bottom-right)."""
    if spec.startswith("gradient:"):
        a, b = (np.array(_hex_bgr(c.strip()), np.float32) for c in spec[9:].split(","))
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        t = np.clip((yy / max(h - 1, 1)) * 0.75 + (xx / max(w - 1, 1)) * 0.25, 0, 1)[..., None]
        return (a * (1 - t) + b * t).astype(np.uint8)
    return np.full((h, w, 3), _hex_bgr(spec), np.uint8)


def cover(img: np.ndarray, w: int, h: int) -> np.ndarray:
    ih, iw = img.shape[:2]
    s = max(w / iw, h / ih)
    nw, nh = max(w, round(iw * s)), max(h, round(ih * s))
    r = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    x, y = (nw - w) // 2, (nh - h) // 2
    return r[y:y + h, x:x + w]


class BackgroundSource:
    def __init__(self, spec: dict, w: int, h: int):
        self.w, self.h, self.kind = w, h, spec["kind"]
        self.cap = None
        if self.kind == "color":
            self.static = color_canvas(spec["color"], w, h)
        elif self.kind == "image":
            img = cv2.imread(str(spec["path"]), cv2.IMREAD_COLOR)
            if img is None:
                raise WorkerError("Background image could not be decoded")
            self.static = cover(img, w, h)
        elif self.kind == "video":
            self.cap = cv2.VideoCapture(str(spec["path"]))
            if not self.cap.isOpened():
                raise WorkerError("Background video could not be opened")
        else:
            raise WorkerError(f"Unknown background kind {self.kind}")

    def frame(self) -> np.ndarray:
        if self.cap is None:
            return self.static
        ok, f = self.cap.read()
        if not ok:  # loop
            self.cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, f = self.cap.read()
            if not ok:
                raise WorkerError("Background video has no readable frames")
        return cover(f, self.w, self.h)

    def close(self):
        if self.cap is not None:
            self.cap.release()


class Segmenter:
    def __init__(self, model: Path):
        import mediapipe as mp
        from mediapipe.tasks import python as mpp
        from mediapipe.tasks.python import vision
        self.mp = mp
        self.seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
            base_options=mpp.BaseOptions(model_asset_path=str(model)),
            running_mode=vision.RunningMode.VIDEO, output_confidence_masks=True, output_category_mask=False))

    def mask(self, bgr: np.ndarray, ts_ms: int) -> np.ndarray:
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        res = self.seg.segment_for_video(self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=rgb), ts_ms)
        m = res.confidence_masks[0].numpy_view()
        return np.squeeze(m).astype(np.float32)

    def close(self):
        self.seg.close()


def chroma_mask(bgr: np.ndarray, key_hex: str) -> np.ndarray:
    key = np.uint8([[list(_hex_bgr(key_hex))]])
    k = cv2.cvtColor(key, cv2.COLOR_BGR2YCrCb)[0, 0].astype(np.float32)
    ycc = cv2.cvtColor(bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    dist = np.sqrt((ycc[..., 1] - k[1]) ** 2 + (ycc[..., 2] - k[2]) ** 2)
    return np.clip((dist - 14) / 22, 0, 1)


def despill(bgr: np.ndarray, key_hex: str) -> np.ndarray:
    b, g, r = cv2.split(bgr.astype(np.int16))
    kb, kg, kr = _hex_bgr(key_hex)
    if kg >= max(kb, kr):
        g = np.minimum(g, np.maximum(r, b))
    elif kb >= max(kg, kr):
        b = np.minimum(b, np.maximum(r, g))
    return cv2.merge([b, g, r]).clip(0, 255).astype(np.uint8)


def composite(src: Path, dest: Path, bg_spec: dict, mode: str, models: dict[str, Path], chroma: str = "#00B140",
              on_progress=None) -> Path:
    """Replace the background of `src` (already framed to the output canvas). Audio is copied from src."""
    w, h, fps = ff.video_size(src)
    cap = cv2.VideoCapture(str(src))
    if not cap.isOpened():
        raise WorkerError("Could not open rendered video for compositing")
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    bg = BackgroundSource(bg_spec, w, h)
    seg = Segmenter(models["selfie_segmenter.tflite"]) if mode == "segmentation" else None
    enc = subprocess.Popen([
        ff.FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", f"{fps:.5f}", "-i", "-",
        "-i", str(src), "-map", "0:v", "-map", "1:a?", *ff.H264, *ff.AAC, "-shortest", str(dest),
    ], stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    prev = None
    i = 0
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if seg:
                m = seg.mask(frame, int(i * 1000 / fps))
                if m.shape[:2] != (h, w):
                    m = cv2.resize(m, (w, h), interpolation=cv2.INTER_LINEAR)
                m = np.clip((m - 0.25) / 0.5, 0, 1)
            else:
                m = chroma_mask(frame, chroma)
                frame = despill(frame, chroma)
            m = cv2.GaussianBlur(m, (0, 0), sigmaX=max(1.0, w / 900))
            if prev is not None:
                m = 0.65 * m + 0.35 * prev  # temporal smoothing → no edge flicker
            prev = m
            a = m[..., None]
            out = (frame.astype(np.float32) * a + bg.frame().astype(np.float32) * (1 - a)).astype(np.uint8)
            enc.stdin.write(out.tobytes())
            i += 1
            if on_progress and i % 50 == 0:
                on_progress(i / total)
        enc.stdin.close()
        err = enc.stderr.read().decode(errors="ignore")
        if enc.wait() != 0:
            raise WorkerError(f"FFmpeg failed while compositing background:\n{err[-1200:]}")
    except BrokenPipeError:
        err = enc.stderr.read().decode(errors="ignore")
        raise WorkerError(f"FFmpeg encoder stopped while compositing:\n{err[-1200:]}")
    finally:
        cap.release()
        bg.close()
        if seg:
            seg.close()
    if i == 0:
        raise WorkerError("No frames were read from the rendered video")
    return dest


def face_center(src: Path, models: dict[str, Path], samples: int = 12) -> tuple[float, float, float] | None:
    """Median normalised face centre (x, y) and height across sampled frames, or None if no face."""
    import mediapipe as mp
    from mediapipe.tasks import python as mpp
    from mediapipe.tasks.python import vision
    det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(
        base_options=mpp.BaseOptions(model_asset_path=str(models["blaze_face_short_range.tflite"])),
        running_mode=vision.RunningMode.IMAGE, min_detection_confidence=0.5))
    cap = cv2.VideoCapture(str(src))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    xs, ys, hs = [], [], []
    try:
        for k in range(samples):
            cap.set(cv2.CAP_PROP_POS_FRAMES, int((k + 0.5) * total / samples))
            ok, f = cap.read()
            if not ok:
                continue
            H, W = f.shape[:2]
            r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(f, cv2.COLOR_BGR2RGB)))
            if r.detections:
                bb = max(r.detections, key=lambda d: d.bounding_box.width * d.bounding_box.height).bounding_box
                xs.append((bb.origin_x + bb.width / 2) / W)
                ys.append((bb.origin_y + bb.height / 2) / H)
                hs.append(bb.height / H)
    finally:
        cap.release()
        det.close()
    if not xs:
        return None
    return float(np.median(xs)), float(np.median(ys)), float(np.median(hs))
