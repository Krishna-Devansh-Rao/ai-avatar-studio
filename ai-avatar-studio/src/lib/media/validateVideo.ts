"use client";
import { analyzeAudio, type Check } from "./audio";
import { loadTrackers, headPose, loadVideo, seek, frameBrightness } from "./mediapipe";

export interface VideoValidation {
  width: number; height: number; duration: number;
  faceVisiblePct: number; brightness: number; meanYaw: number; meanPitch: number; multiFacePct: number;
  checks: Check[];
}

export async function validateTrainingVideo(file: File, onProgress?: (p: number, msg: string) => void): Promise<VideoValidation> {
  const url = URL.createObjectURL(file);
  try {
    onProgress?.(5, "Reading video");
    const v = await loadVideo(url);
    await new Promise((r) => (isFinite(v.duration) ? r(null) : (v.ondurationchange = () => r(null))));
    const { videoWidth: width, videoHeight: height, duration } = v;

    onProgress?.(15, "Loading face tracker");
    const trackers = await loadTrackers({ gestures: false, pose: false });
    const canvas = document.createElement("canvas");
    const N = 24;
    let faces = 0, multi = 0, bright = 0, yawS = 0, pitchS = 0, poseN = 0;
    for (let i = 0; i < N; i++) {
      const t = ((i + 0.5) / N) * duration;
      await seek(v, t);
      bright += frameBrightness(v, canvas);
      const res = trackers.face.detectForVideo(v, Math.round(t * 1000) + i);
      if (res.faceLandmarks.length) faces++;
      if (res.faceLandmarks.length > 1) multi++;
      const m = res.facialTransformationMatrixes?.[0]?.data;
      if (m) { const p = headPose(Array.from(m)); yawS += p.yaw; pitchS += p.pitch; poseN++; }
      onProgress?.(15 + Math.round((i / N) * 60), "Checking face, lighting and angle");
    }
    trackers.close();
    const faceVisiblePct = (faces / N) * 100;
    const multiFacePct = (multi / N) * 100;
    const brightness = bright / N;
    const meanYaw = poseN ? yawS / poseN : 0;
    const meanPitch = poseN ? pitchS / poseN : 0;
    const shortSide = Math.min(width, height);

    onProgress?.(80, "Measuring audio");
    let audioChecks: Check[] = [];
    try {
      const aq = await analyzeAudio(file, { minSec: 10, maxSec: 600, idealMin: 30 });
      audioChecks = aq.checks.filter((c) => c.key !== "duration").map((c) =>
        c.key === "noise" ? { ...c, label: "Background noise" } : c.key === "level" ? { ...c, label: "Audio quality" } : c);
    } catch (e) {
      audioChecks = [{ key: "audio", label: "Audio track", level: "warn", value: "not readable", advice: (e as Error).message + " Voice is cloned separately in Voice Studio, so this is not blocking." }];
    }

    const checks: Check[] = [
      { key: "face", label: "Face visibility", value: `${faceVisiblePct.toFixed(0)} % of frames`,
        level: faceVisiblePct >= 90 ? "pass" : faceVisiblePct >= 70 ? "warn" : "fail",
        advice: faceVisiblePct < 90 ? "Keep your whole face in frame for the entire recording." : undefined },
      { key: "single", label: "Single person", value: multiFacePct > 0 ? `${multiFacePct.toFixed(0)} % frames with 2+ faces` : "OK",
        level: multiFacePct > 10 ? "fail" : multiFacePct > 0 ? "warn" : "pass" },
      { key: "resolution", label: "Video resolution", value: `${width}×${height}`,
        level: shortSide >= 720 ? "pass" : shortSide >= 480 ? "warn" : "fail",
        advice: shortSide < 720 ? "Record at 720p or 1080p." : undefined },
      { key: "lighting", label: "Lighting", value: `luma ${brightness.toFixed(0)}/255`,
        level: brightness < 50 || brightness > 215 ? "fail" : brightness < 75 || brightness > 190 ? "warn" : "pass",
        advice: brightness < 75 ? "Too dark. Face a window or add a soft light in front of you." : brightness > 190 ? "Overexposed. Reduce light or exposure." : undefined },
      { key: "angle", label: "Camera angle", value: `yaw ${meanYaw.toFixed(0)}° · pitch ${meanPitch.toFixed(0)}°`,
        level: Math.abs(meanYaw) <= 15 && Math.abs(meanPitch) <= 15 ? "pass" : Math.abs(meanYaw) <= 25 && Math.abs(meanPitch) <= 25 ? "warn" : "fail",
        advice: Math.abs(meanYaw) > 15 || Math.abs(meanPitch) > 15 ? "Place the camera at eye level, facing you straight on." : undefined },
      { key: "duration", label: "Video duration", value: `${duration.toFixed(1)} s`,
        level: duration < 10 || duration > 600 ? "fail" : duration < 30 ? "warn" : "pass",
        advice: duration < 30 ? "30–90 seconds of natural talking gives the best avatar." : undefined },
      ...audioChecks,
    ];
    onProgress?.(100, "Done");
    return { width, height, duration, faceVisiblePct, brightness, meanYaw, meanPitch, multiFacePct, checks };
  } finally {
    URL.revokeObjectURL(url);
  }
}
