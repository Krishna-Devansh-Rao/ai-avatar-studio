"use client";
import { useMemo, useState } from "react";
import type { AnalysisEvent, AnalysisSummary, TimelinePoint } from "@/lib/media/analyze";
import { fmtDuration, cn } from "@/lib/format";
import { Download } from "lucide-react";

const SERIES = [
  { key: "yaw", label: "Head yaw °", color: "#ffb347", min: -45, max: 45 },
  { key: "pitch", label: "Head pitch °", color: "#5ec8f2", min: -45, max: 45 },
  { key: "smile", label: "Smile", color: "#3ddc97", min: 0, max: 1 },
  { key: "jaw", label: "Mouth open", color: "#ff4d3d", min: 0, max: 1 },
  { key: "gazeX", label: "Gaze L↔R", color: "#c79bff", min: -1, max: 1 },
] as const;

function Chart({ timeline, events, duration }: { timeline: TimelinePoint[]; events: AnalysisEvent[]; duration: number }) {
  const [on, setOn] = useState<Record<string, boolean>>({ yaw: true, pitch: true, smile: true, jaw: false, gazeX: false });
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, H = 220, pad = 8;
  const x = (t: number) => pad + (t / Math.max(duration, 0.01)) * (W - pad * 2);
  const paths = useMemo(() => SERIES.map((s) => {
    let d = "", pen = false;
    for (const p of timeline) {
      const v = p[s.key as keyof TimelinePoint] as number | null;
      if (v == null) { pen = false; continue; }
      const y = H - pad - ((Math.max(s.min, Math.min(s.max, v)) - s.min) / (s.max - s.min)) * (H - pad * 2);
      d += `${pen ? "L" : "M"}${x(p.t).toFixed(1)},${y.toFixed(1)}`;
      pen = true;
    }
    return { ...s, d };
  }), [timeline, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  const hp = hover != null ? timeline[Math.min(timeline.length - 1, Math.max(0, Math.round((hover / W) * timeline.length)))] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        {SERIES.map((s) => (
          <button key={s.key} onClick={() => setOn((o) => ({ ...o, [s.key]: !o[s.key] }))}
            className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", on[s.key] ? "border-ink-500 text-ink-100" : "border-ink-700 text-ink-500")}>
            <span className="size-2 rounded-full" style={{ background: s.color, opacity: on[s.key] ? 1 : 0.3 }} />{s.label}
          </button>
        ))}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H + 26}`} className="w-full" onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(((e.clientX - r.left) / r.width) * W); }}>
          <rect x={0} y={0} width={W} height={H} rx={10} fill="#0e0e11" stroke="#23232a" />
          {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={pad} x2={W - pad} y1={H * f} y2={H * f} stroke="#18181d" />)}
          {timeline.filter((p) => !p.face).map((p, i) => (
            <rect key={i} x={x(p.t)} y={0} width={Math.max(1, (W / timeline.length))} height={H} fill="#ff4d3d" opacity={0.06} />
          ))}
          {paths.filter((p) => on[p.key]).map((p) => <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeWidth={1.4} strokeLinejoin="round" />)}
          {events.map((e, i) => (
            <circle key={i} cx={x(e.t)} cy={H + 12} r={e.type === "gesture" ? 4 : 2.5}
              fill={e.type === "blink" ? "#74747f" : e.type === "gesture" ? "#ffb347" : "#3ddc97"}><title>{`${e.label} @ ${e.t}s`}</title></circle>
          ))}
          {hover != null && <line x1={hover} x2={hover} y1={0} y2={H} stroke="#ececf0" strokeOpacity={0.3} />}
        </svg>
        {hp && (
          <div className="pointer-events-none absolute right-2 top-2 rounded-md border border-ink-600 bg-ink-900/90 px-2.5 py-1.5 readout text-[11px] text-ink-200">
            t={hp.t.toFixed(1)}s · yaw {hp.yaw ?? "—"} · pitch {hp.pitch ?? "—"} · smile {hp.smile ?? "—"} · hands {hp.hands}
          </div>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-500">Bottom row: ● gestures (amber), smiles (green), blinks (grey). Red shading = face not detected.</p>
    </div>
  );
}

export function AnalysisReport({ summary, timeline, events }: { summary: AnalysisSummary; timeline: TimelinePoint[]; events: AnalysisEvent[] }) {
  const cards = [
    ["Face visible", `${summary.face_visible_pct}%`],
    ["Blink rate", `${summary.blink_rate_per_min}/min`],
    ["Head yaw range", `${summary.head_pose.yaw_range}°`],
    ["Head pitch range", `${summary.head_pose.pitch_range}°`],
    ["Eye contact", `${summary.gaze.at_camera_pct}%`],
    ["Smiling", `${summary.smile.smiling_pct}%`],
    ["Talking frames", `${summary.mouth.talking_pct}%`],
    ["Gestures", `${summary.hands.gesture_rate_per_min}/min`],
  ];
  function exportJson() {
    const blob = new Blob([JSON.stringify({ summary, events, timeline }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "motion-analysis.json";
    a.click();
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(([l, v]) => (
          <div key={l} className="rounded-xl border border-ink-700 bg-ink-900 p-3.5">
            <p className="label-caps">{l}</p><p className="readout mt-1.5 text-xl">{v}</p>
          </div>
        ))}
      </div>
      <Chart timeline={timeline} events={events} duration={summary.duration} />
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-ink-700 p-4">
          <p className="label-caps mb-3">Expressions</p>
          {Object.entries(summary.expressions).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
            <div key={k} className="mb-2">
              <div className="mb-1 flex justify-between text-xs"><span className="capitalize">{k}</span><span className="readout">{v}%</span></div>
              <div className="h-1.5 rounded bg-ink-700"><div className="h-full rounded bg-amber" style={{ width: `${v}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-ink-700 p-4 text-sm">
          <p className="label-caps mb-3">Hands & posture</p>
          <p>Hands visible: <span className="readout">{summary.hands.visible_pct}%</span></p>
          <p>Gestures detected: <span className="readout">{summary.hands.gesture_count}</span></p>
          <ul className="mt-2 space-y-0.5 text-xs text-ink-400">
            {Object.entries(summary.hands.gestures).map(([g, c]) => <li key={g}>{g.replace(/_/g, " ")} × {c}</li>)}
          </ul>
          {summary.posture && (
            <p className="mt-3">Upper body: <span className="readout">{summary.posture.detected_pct}%</span> · {summary.posture.lean_note ?? "—"}</p>
          )}
        </div>
        <div className="rounded-xl border border-ink-700 p-4 text-sm">
          <p className="label-caps mb-3">Best frontal segments</p>
          {summary.best_segments.length ? (
            <ul className="readout space-y-1 text-xs">
              {summary.best_segments.slice(0, 8).map((s, i) => <li key={i}>{fmtDuration(s.start)} → {fmtDuration(s.end)} <span className="text-ink-500">({(s.end - s.start).toFixed(1)}s)</span></li>)}
            </ul>
          ) : <p className="text-xs text-tally">No frontal segment ≥ 2 s found. Re-record facing the camera.</p>}
          <p className="mt-3 text-xs text-ink-500">The avatar base clip is built from these segments.</p>
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-ink-500">
        <span>{summary.frames_analyzed} frames @ {summary.sample_fps} fps · {fmtDuration(summary.duration)} · MediaPipe landmark tracking (motion profile, not a trained generative model)</span>
        <button onClick={exportJson} className="flex items-center gap-1 hover:text-ink-200"><Download className="size-3" /> Export JSON</button>
      </div>
    </div>
  );
}
