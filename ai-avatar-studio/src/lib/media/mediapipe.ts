"use client";
import type { FaceLandmarker, GestureRecognizer, PoseLandmarker } from "@mediapipe/tasks-vision";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const MODELS = {
  face: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  gesture: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
  pose: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
};

export interface Trackers { face: FaceLandmarker; gesture?: GestureRecognizer; pose?: PoseLandmarker; close: () => void }

export async function loadTrackers(opts: { gestures: boolean; pose: boolean }): Promise<Trackers> {
  const vision = await import("@mediapipe/tasks-vision");
  const files = await vision.FilesetResolver.forVisionTasks(WASM);
  const delegate = "GPU" as const;
  const face = await vision.FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODELS.face, delegate },
    runningMode: "VIDEO",
    numFaces: 2,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
  const gesture = opts.gestures
    ? await vision.GestureRecognizer.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODELS.gesture, delegate }, runningMode: "VIDEO", numHands: 2,
      })
    : undefined;
  const pose = opts.pose
    ? await vision.PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODELS.pose, delegate }, runningMode: "VIDEO", numPoses: 1,
      })
    : undefined;
  return { face, gesture, pose, close: () => { face.close(); gesture?.close(); pose?.close(); } };
}

/** Euler angles (degrees) from MediaPipe's 4x4 column-major facial transformation matrix. */
export function headPose(m: number[]) {
  const r = (i: number, j: number) => m[j * 4 + i];
  const pitch = Math.atan2(r(2, 1), r(2, 2));
  const yaw = Math.asin(Math.max(-1, Math.min(1, -r(2, 0))));
  const roll = Math.atan2(r(1, 0), r(0, 0));
  const d = 180 / Math.PI;
  return { yaw: yaw * d, pitch: pitch * d, roll: roll * d };
}

export function blend(cats: { categoryName: string; score: number }[] | undefined) {
  const o: Record<string, number> = {};
  cats?.forEach((c) => (o[c.categoryName] = c.score));
  return o;
}

export function loadVideo(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = src;
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error("This video can't be decoded by your browser. Try MP4 (H.264) or WebM."));
  });
}

export function seek(v: HTMLVideoElement, t: number) {
  return new Promise<void>((resolve) => {
    const done = () => { v.removeEventListener("seeked", done); resolve(); };
    v.addEventListener("seeked", done);
    v.currentTime = Math.min(t, Math.max(0, v.duration - 0.05));
  });
}

/** Mean luma (0-255) of the current frame, downscaled. */
export function frameBrightness(v: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const w = 96, h = Math.max(1, Math.round((96 * v.videoHeight) / v.videoWidth));
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(v, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return s / (d.length / 4);
}
