"use client";

export type CheckLevel = "pass" | "warn" | "fail";
export interface Check { key: string; label: string; level: CheckLevel; value: string; advice?: string }

export interface AudioQuality {
  duration: number;
  speechLevelDb: number;
  noiseFloorDb: number;
  snrDb: number;
  clippingPct: number;
  silencePct: number;
  checks: Check[];
}

const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));

/** Decodes any browser-playable audio/video file and measures level, noise floor, SNR and clipping. */
export async function analyzeAudio(file: Blob, opts: { minSec: number; maxSec: number; idealMin: number }): Promise<AudioQuality> {
  const buf = await file.arrayBuffer();
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  let audio: AudioBuffer;
  try {
    audio = await ctx.decodeAudioData(buf.slice(0));
  } catch {
    await ctx.close();
    throw new Error("Could not decode the audio track. The file may have no audio or use an unsupported codec.");
  }
  await ctx.close();

  const ch = audio.getChannelData(0);
  const win = Math.floor(audio.sampleRate * 0.05);
  const rms: number[] = [];
  let clipped = 0;
  for (let i = 0; i + win <= ch.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) {
      const v = ch[j];
      s += v * v;
      if (Math.abs(v) >= 0.995) clipped++;
    }
    rms.push(Math.sqrt(s / win));
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const noiseFloorDb = db(pct(0.1));
  const speechLevelDb = db(pct(0.9));
  const snrDb = speechLevelDb - noiseFloorDb;
  const clippingPct = (clipped / Math.max(1, ch.length)) * 100;
  const silencePct = (rms.filter((r) => db(r) < noiseFloorDb + 6).length / Math.max(1, rms.length)) * 100;
  const duration = audio.duration;

  const checks: Check[] = [
    {
      key: "duration", label: "Duration", value: `${duration.toFixed(1)} s`,
      level: duration < opts.minSec || duration > opts.maxSec ? "fail" : duration < opts.idealMin ? "warn" : "pass",
      advice: duration < opts.idealMin ? `Aim for at least ${opts.idealMin} seconds of clear speech.` : undefined,
    },
    {
      key: "level", label: "Speech loudness", value: `${speechLevelDb.toFixed(1)} dBFS`,
      level: speechLevelDb < -38 ? "fail" : speechLevelDb < -28 ? "warn" : "pass",
      advice: speechLevelDb < -28 ? "Move closer to the microphone or raise input gain." : undefined,
    },
    {
      key: "noise", label: "Background noise", value: `${noiseFloorDb.toFixed(1)} dBFS`,
      level: noiseFloorDb > -40 ? "fail" : noiseFloorDb > -50 ? "warn" : "pass",
      advice: noiseFloorDb > -50 ? "Record in a quieter room; turn off fans/AC; avoid echoey rooms." : undefined,
    },
    {
      key: "snr", label: "Signal-to-noise", value: `${snrDb.toFixed(1)} dB`,
      level: snrDb < 15 ? "fail" : snrDb < 25 ? "warn" : "pass",
    },
    {
      key: "clipping", label: "Clipping", value: `${clippingPct.toFixed(3)} %`,
      level: clippingPct > 0.1 ? "fail" : clippingPct > 0.01 ? "warn" : "pass",
      advice: clippingPct > 0.01 ? "Audio is distorting. Lower the microphone gain." : undefined,
    },
  ];
  return { duration, speechLevelDb, noiseFloorDb, snrDb, clippingPct, silencePct, checks };
}

export const overall = (checks: Check[]): CheckLevel =>
  checks.some((c) => c.level === "fail") ? "fail" : checks.some((c) => c.level === "warn") ? "warn" : "pass";
