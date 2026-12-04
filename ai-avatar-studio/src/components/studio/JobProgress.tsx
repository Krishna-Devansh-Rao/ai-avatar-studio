"use client";
import { CircleCheck, CircleX, LoaderCircle, Circle, RefreshCw, Square } from "lucide-react";
import { useState } from "react";
import { useJob } from "@/lib/hooks";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Alert, Button, Progress, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/format";
import type { GenerationJob } from "@/lib/types";

export function JobProgress({ jobId, onDone, compact }: { jobId: string; onDone?: (job: GenerationJob) => void; compact?: boolean }) {
  const { job, error, refresh } = useJob(jobId);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notified, setNotified] = useState<string | null>(null);

  if (job && job.status === "succeeded" && notified !== job.id) {
    setNotified(job.id);
    onDone?.(job);
  }

  async function act(fn: "retry_job" | "cancel_job") {
    setBusy(true);
    setActionError(null);
    const { error } = await supabaseBrowser().rpc(fn, { p_job_id: jobId });
    setBusy(false);
    if (error) setActionError(error.message);
    refresh();
  }

  if (error) return <Alert tone="bad" title="Could not load job">{error}</Alert>;
  if (!job) return <div className="flex items-center gap-2 text-sm text-ink-400"><LoaderCircle className="size-4 animate-spin" /> Loading job…</div>;

  const live = job.status === "running" || job.status === "queued";
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <StatusBadge status={job.status} />
          <span className="readout text-xs text-ink-400">{job.progress}% · attempt {job.attempts}</span>
        </div>
        <div className="flex gap-2">
          {live && <Button variant="ghost" onClick={() => act("cancel_job")} loading={busy}><Square className="size-3" /> Cancel</Button>}
          {(job.status === "failed" || job.status === "canceled") && (
            <Button onClick={() => act("retry_job")} loading={busy}><RefreshCw className="size-3.5" /> Retry from failed stage</Button>
          )}
        </div>
      </div>
      <Progress value={job.progress} live={live} />
      {job.status === "queued" && (
        <p className="text-xs text-ink-400">Waiting for a GPU worker to pick this up. If none is running, start one (API Settings → Worker).</p>
      )}
      {!compact && (
        <ol className="space-y-1.5">
          {job.stages.map((s) => (
            <li key={s.key} className={cn("flex items-start gap-3 rounded-lg px-3 py-2 text-sm",
              s.status === "running" && "bg-ink-800", s.status === "failed" && "bg-tally/5")}>
              {s.status === "done" ? <CircleCheck className="mt-0.5 size-4 text-signal" />
                : s.status === "running" ? <LoaderCircle className="mt-0.5 size-4 animate-spin text-amber" />
                : s.status === "failed" ? <CircleX className="mt-0.5 size-4 text-tally" />
                : <Circle className="mt-0.5 size-4 text-ink-600" />}
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-3">
                  <span className={cn(s.status === "pending" && "text-ink-500", s.status === "skipped" && "text-ink-500 line-through")}>{s.label}</span>
                  {s.started_at && s.finished_at && (
                    <span className="readout text-xs text-ink-500">{((+new Date(s.finished_at) - +new Date(s.started_at)) / 1000).toFixed(1)}s</span>
                  )}
                </div>
                {s.detail && <p className="text-xs text-ink-400">{s.detail}</p>}
                {s.error && <p className="readout mt-1 whitespace-pre-wrap break-words text-xs text-tally">{s.error}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {job.error && <Alert tone="bad" title="Provider error">{job.error}</Alert>}
      {actionError && <Alert tone="bad">{actionError}</Alert>}
    </div>
  );
}
