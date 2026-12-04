"use client";
import { loadTrackers, headPose, blend, loadVideo, seek } from "./mediapipe";

export interface TimelinePoint {
  t: number;          // seconds
  face: 0 | 1;
  yaw: number | null; pitch: number | null; roll: number | null;
  gazeX: number | null; gazeY: number | null;
  smile: number | null; jaw: number | null; blink: number | null;
  brow: number | null;
  hands: number;
}

export interface AnalysisEvent { t: number; type: "blink" | "gesture" | "smile"; label: string; duration?: number }

export interface AnalysisSummary {
  duration: number;
  frames_analyzed: number;
  sample_fps: number;
  face_visible_pct: number;
  blink_count: number;
  blink_rate_per_min: number;
  head_pose: { yaw_mean: number; yaw_range: number; pitch_mean: number; pitch_range: number; roll_mean: number };
  gaze: { horizontal_mean: number; vertical_mean: number; at_camera_pct: number };
  smile: { mean: number; max: number; smiling_pct: number };
  mouth: { jaw_open_mean: number; talking_pct: number };
  expressions: Record<string, number>; // % of face frames
  hands: { visible_pct: number; gesture_count: number; gesture_rate_per_min: number; gestures: Record<string, number> };
  posture: { detected_pct: number; shoulder_tilt_mean: number | null; lean_note: string | null } | null;
  best_segments: { start: number; end: number }[];
}

export interface AnalysisResult { summary: AnalysisSummary; timeline: TimelinePoint[]; events: AnalysisEvent[] }

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pctile = (a: number[], p: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Analyzes training footage with MediaPipe (face landmarks + blendshapes, gestures, pose).
 * This produces a motion & presentation profile — it does NOT train a generative model.
 */
export async function analyzeFootage(
  src: string,
  opts: { sampleFps?: number; maxSeconds?: number; onProgress?: (pct: number, msg: string) => void; signal?: AbortSignal } = {},
): Promise<AnalysisResult> {
  const sampleFps = opts.sampleFps ?? 10;
  const p = opts.onProgress ?? (() => {});
  p(2, "Loading video");
  const v = await loadVideo(src);
  await new Promise((r) => (isFinite(v.duration) ? r(null) : (v.ondurationchange = () => r(null))));
  const duration = Math.min(v.duration, opts.maxSeconds ?? 180);

  p(6, "Loading MediaPipe models (face, hands, pose)");
  const tr = await loadTrackers({ gestures: true, pose: true });

  const timeline: TimelinePoint[] = [];
  const events: AnalysisEvent[] = [];
  const gestureCounts: Record<string, number> = {};
  const exprCounts: Record<string, number> = { neutral: 0, happy: 0, curious: 0, serious: 0, talking: 0 };
  const shoulderTilts: number[] = [];
  let poseFrames = 0, poseTried = 0, handFrames = 0;
  let blinkOn = false, blinkStart = 0, lastGesture = "None", lastGestureT = -10, smileOn = false;

  const total = Math.floor(duration * sampleFps);
  try {
    for (let i = 0; i < total; i++) {
      if (opts.signal?.aborted) throw new Error("Analysis canceled");
      const t = i / sampleFps;
      await seek(v, t);
      const ts = Math.round(t * 1000) + 1;

      const fr = tr.face.detectForVideo(v, ts);
      const hasFace = fr.faceLandmarks.length > 0;
      const bs = blend(fr.faceBlendshapes?.[0]?.categories);
      const m = fr.facialTransformationMatrixes?.[0]?.data;
      const pose = m ? headPose(Array.from(m)) : null;

      const blinkScore = hasFace ? ((bs.eyeBlinkLeft ?? 0) + (bs.eyeBlinkRight ?? 0)) / 2 : null;
      const smile = hasFace ? ((bs.mouthSmileLeft ?? 0) + (bs.mouthSmileRight ?? 0)) / 2 : null;
      const jaw = hasFace ? bs.jawOpen ?? 0 : null;
      const brow = hasFace ? bs.browInnerUp ?? 0 : null;
      const browDown = hasFace ? ((bs.browDownLeft ?? 0) + (bs.browDownRight ?? 0)) / 2 : 0;
      const gazeX = hasFace ? ((bs.eyeLookOutLeft ?? 0) - (bs.eyeLookInLeft ?? 0) + (bs.eyeLookInRight ?? 0) - (bs.eyeLookOutRight ?? 0)) / 2 : null;
      const gazeY = hasFace ? (((bs.eyeLookUpLeft ?? 0) + (bs.eyeLookUpRight ?? 0)) - ((bs.eyeLookDownLeft ?? 0) + (bs.eyeLookDownRight ?? 0))) / 2 : null;

      // Blink events (rising/falling edge with hysteresis)
      if (blinkScore != null) {
        if (!blinkOn && blinkScore > 0.5) { blinkOn = true; blinkStart = t; }
        else if (blinkOn && blinkScore < 0.3) {
          blinkOn = false;
          if (t - blinkStart < 0.8) events.push({ t: r2(blinkStart), type: "blink", label: "Blink", duration: r2(t - blinkStart) });
        }
      }
      // Smile events
      if (smile != null) {
        if (!smileOn && smile > 0.55) { smileOn = true; events.push({ t: r2(t), type: "smile", label: "Smile" }); }
        else if (smileOn && smile < 0.35) smileOn = false;
      }
      // Expression classification
      if (hasFace) {
        const e = smile! > 0.5 ? "happy" : brow! > 0.45 ? "curious" : browDown > 0.4 ? "serious" : jaw! > 0.15 ? "talking" : "neutral";
        exprCounts[e]++;
      }

      // Hands & gestures (every 2nd sample to save time)
      let hands = 0;
      if (tr.gesture && i % 2 === 0) {
        const g = tr.gesture.recognizeForVideo(v, ts);
        hands = g.landmarks.length;
        if (hands) handFrames++;
        const name = g.gestures?.[0]?.[0]?.categoryName ?? "None";
        if (name !== "None" && (name !== lastGesture || t - lastGestureT > 2)) {
          events.push({ t: r2(t), type: "gesture", label: name.replace(/_/g, " ") });
          gestureCounts[name] = (gestureCounts[name] ?? 0) + 1;
          lastGestureT = t;
        }
        lastGesture = name;
      } else if (timeline.length) hands = timeline[timeline.length - 1].hands;

      // Upper-body posture (every 5th sample)
      if (tr.pose && i % 5 === 0) {
        poseTried++;
        const pr = tr.pose.detectForVideo(v, ts);
        const lm = pr.landmarks?.[0];
        if (lm && lm[11] && lm[12] && (lm[11].visibility ?? 1) > 0.5 && (lm[12].visibility ?? 1) > 0.5) {
          poseFrames++;
          shoulderTilts.push((Math.atan2(lm[12].y - lm[11].y, lm[12].x - lm[11].x) * 180) / Math.PI);
        }
      }

      timeline.push({
        t: r2(t), face: hasFace ? 1 : 0,
        yaw: pose ? r2(pose.yaw) : null, pitch: pose ? r2(pose.pitch) : null, roll: pose ? r2(pose.roll) : null,
        gazeX: gazeX != null ? r2(gazeX) : null, gazeY: gazeY != null ? r2(gazeY) : null,
        smile: smile != null ? r2(smile) : null, jaw: jaw != null ? r2(jaw) : null,
        blink: blinkScore != null ? r2(blinkScore) : null, brow: brow != null ? r2(brow) : null, hands,
      });
      if (i % 5 === 0) p(8 + Math.round((i / total) * 88), `Analyzing frame ${i + 1} / ${total}`);
    }
  } finally {
    tr.close();
  }

  const faceFrames = timeline.filter((x) => x.face);
  const yaws = faceFrames.map((x) => x.yaw ?? 0), pitches = faceFrames.map((x) => x.pitch ?? 0);
  const smiles = faceFrames.map((x) => x.smile ?? 0), jaws = faceFrames.map((x) => x.jaw ?? 0);
  const gx = faceFrames.map((x) => x.gazeX ?? 0), gy = faceFrames.map((x) => x.gazeY ?? 0);
  const blinks = events.filter((e) => e.type === "blink").length;
  const gestures = events.filter((e) => e.type === "gesture").length;
  const minutes = Math.max(duration / 60, 1 / 60);

  // Best segments: frontal, face visible, >= 2 s
  const best: { start: number; end: number }[] = [];
  let segStart: number | null = null;
  for (const x of timeline) {
    const good = x.face && Math.abs(x.yaw ?? 99) < 20 && Math.abs(x.pitch ?? 99) < 20;
    if (good && segStart == null) segStart = x.t;
    if (!good && segStart != null) { if (x.t - segStart >= 2) best.push({ start: segStart, end: x.t }); segStart = null; }
  }
  if (segStart != null && duration - segStart >= 2) best.push({ start: segStart, end: r2(duration) });

  const exprTotal = Math.max(1, faceFrames.length);
  const tiltMean = shoulderTilts.length ? mean(shoulderTilts.map((a) => (a > 90 ? a - 180 : a < -90 ? a + 180 : a))) : null;

  const summary: AnalysisSummary = {
    duration: r2(duration),
    frames_analyzed: timeline.length,
    sample_fps: sampleFps,
    face_visible_pct: r2((faceFrames.length / Math.max(1, timeline.length)) * 100),
    blink_count: blinks,
    blink_rate_per_min: r2(blinks / minutes),
    head_pose: {
      yaw_mean: r2(mean(yaws)), yaw_range: r2(pctile(yaws, 0.95) - pctile(yaws, 0.05)),
      pitch_mean: r2(mean(pitches)), pitch_range: r2(pctile(pitches, 0.95) - pctile(pitches, 0.05)),
      roll_mean: r2(mean(faceFrames.map((x) => x.roll ?? 0))),
    },
    gaze: {
      horizontal_mean: r2(mean(gx)), vertical_mean: r2(mean(gy)),
      at_camera_pct: r2((faceFrames.filter((x) => Math.abs(x.gazeX ?? 1) < 0.25 && Math.abs(x.gazeY ?? 1) < 0.3).length / exprTotal) * 100),
    },
    smile: { mean: r2(mean(smiles)), max: r2(Math.max(0, ...smiles)), smiling_pct: r2((smiles.filter((s) => s > 0.5).length / exprTotal) * 100) },
    mouth: { jaw_open_mean: r2(mean(jaws)), talking_pct: r2((jaws.filter((j) => j > 0.1).length / exprTotal) * 100) },
    expressions: Object.fromEntries(Object.entries(exprCounts).map(([k, c]) => [k, r2((c / exprTotal) * 100)])),
    hands: {
      visible_pct: r2((handFrames / Math.max(1, Math.ceil(timeline.length / 2))) * 100),
      gesture_count: gestures, gesture_rate_per_min: r2(gestures / minutes), gestures: gestureCounts,
    },
    posture: poseTried
      ? {
          detected_pct: r2((poseFrames / poseTried) * 100),
          shoulder_tilt_mean: tiltMean != null ? r2(tiltMean) : null,
          lean_note: tiltMean == null ? null : Math.abs(tiltMean) < 3 ? "Shoulders level" : `Shoulders tilted ~${Math.abs(tiltMean).toFixed(0)}°`,
        }
      : null,
    best_segments: best,
  };
  p(100, "Analysis complete");
  return { summary, timeline, events };
}

/** Downsample timeline for storage (max ~600 points). */
export function compactTimeline(tl: TimelinePoint[], max = 600) {
  if (tl.length <= max) return tl;
  const step = tl.length / max;
  return Array.from({ length: max }, (_, i) => tl[Math.floor(i * step)]);
}
