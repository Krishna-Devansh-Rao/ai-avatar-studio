"use client";
import { useRef, useState } from "react";
import { ScanFace } from "lucide-react";
import { analyzeFootage, compactTimeline, type AnalysisResult } from "@/lib/media/analyze";
import { supabaseBrowser } from "@/lib/supabase/client";
import { signedUrl } from "@/lib/storage";
import { Alert, Button, Progress } from "@/components/ui";

/** Runs MediaPipe analysis on an avatar's training video and saves facial_analysis + motion_profiles. */
export function AnalysisRunner({ avatarId, sessionId, videoPath, localFile, onSaved }: {
  avatarId: string; sessionId?: string | null; videoPath: string; localFile?: File | null; onSaved: (r: AnalysisResult) => void;
}) {
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    abort.current = new AbortController();
    let objectUrl: string | null = null;
    try {
      const src = localFile ? (objectUrl = URL.createObjectURL(localFile)) : await signedUrl("uploads", videoPath);
      const result = await analyzeFootage(src, { onProgress: (p, m) => { setPct(p); setMsg(m); }, signal: abort.current.signal });
      setMsg("Saving analysis");
      const sb = supabaseBrowser();
      const { data: auth } = await sb.auth.getUser();
      const uid = auth.user!.id;
      const { data: fa, error: e1 } = await sb.from("facial_analysis").insert({
        user_id: uid, avatar_id: avatarId, session_id: sessionId ?? null,
        summary: result.summary, timeline: compactTimeline(result.timeline), events: result.events,
      }).select("id").single();
      if (e1) throw new Error(e1.message);
      const s = result.summary;
      const { error: e2 } = await sb.from("motion_profiles").upsert({
        user_id: uid, avatar_id: avatarId, analysis_id: fa.id,
        blink_rate_per_min: s.blink_rate_per_min, head_yaw_range: s.head_pose.yaw_range, head_pitch_range: s.head_pose.pitch_range,
        smile_mean: s.smile.mean, gesture_rate_per_min: s.hands.gesture_rate_per_min, best_segments: s.best_segments,
        profile: { gaze: s.gaze, expressions: s.expressions, mouth: s.mouth, posture: s.posture, head_pose: s.head_pose },
        updated_at: new Date().toISOString(),
      }, { onConflict: "avatar_id" });
      if (e2) throw new Error(e2.message);
      await sb.from("avatar_profiles").update({ status: "analyzed" }).eq("id", avatarId).in("status", ["draft", "uploaded", "analyzed", "failed"]);
      onSaved(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setRunning(false);
    }
  }

  return (
    <div className="space-y-3">
      {running ? (
        <>
          <Progress value={pct} live />
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span className="readout">{msg}</span>
            <button className="hover:text-ink-100" onClick={() => abort.current?.abort()}>Cancel</button>
          </div>
        </>
      ) : (
        <Button variant="primary" onClick={run}><ScanFace className="size-4" /> Run face & gesture analysis</Button>
      )}
      {error && <Alert tone="bad" title="Analysis failed">{error}</Alert>}
      <p className="text-xs text-ink-500">Runs locally in your browser with Google MediaPipe (WebGL). Nothing leaves your device except the final report.</p>
    </div>
  );
}
