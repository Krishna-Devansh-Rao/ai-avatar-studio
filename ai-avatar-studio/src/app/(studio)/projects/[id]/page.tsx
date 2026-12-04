"use client";
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Pencil, RefreshCw, Trash } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { signedUrl, removeFiles } from "@/lib/storage";
import { deleteProject } from "@/lib/projects";
import type { VideoGeneration, VideoProject } from "@/lib/types";
import { Alert, Button, Card, PageHeader, Spinner, StatusBadge } from "@/components/ui";
import { StoredVideo } from "@/components/studio/Media";
import { JobProgress } from "@/components/studio/JobProgress";
import { fmtDate, fmtDuration } from "@/lib/format";

export default function ProjectDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const sb = supabaseBrowser();
  const router = useRouter();
  const [p, setP] = useState<(VideoProject & { scripts: { body: string } | null }) | null>(null);
  const [gens, setGens] = useState<VideoGeneration[]>([]);
  const [jobs, setJobs] = useState<{ id: string; status: string; created_at: string; error: string | null }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await sb.from("video_projects").select("*, scripts(body)").eq("id", id).maybeSingle();
    if (error || !data) return setErr(error?.message ?? "Project not found");
    setP(data as VideoProject & { scripts: { body: string } | null });
    const [{ data: g }, { data: j }] = await Promise.all([
      sb.from("video_generations").select("*").eq("project_id", id).order("created_at", { ascending: false }),
      sb.from("generation_jobs").select("id,status,created_at,error").eq("project_id", id).order("created_at", { ascending: false }).limit(10),
    ]);
    setGens((g ?? []) as VideoGeneration[]);
    setJobs(j ?? []);
  }, [id, sb]);
  useEffect(() => { load(); }, [load]);

  async function regenerate() {
    if (!p) return;
    setBusy(true); setErr(null);
    const r = await fetch("/api/generate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: p.id, title: p.title, script: p.scripts?.body ?? "", avatar_id: p.avatar_id, voice_id: p.voice_id, background_id: p.background_id, settings: p.settings }),
    });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) return setErr(j.error);
    load();
  }

  async function download(g: VideoGeneration) {
    const url = await signedUrl("generated", g.output_path!, 600);
    const a = document.createElement("a");
    a.href = `${url}&download=${encodeURIComponent(p?.title ?? "video")}.mp4`;
    a.click();
  }

  async function delGen(g: VideoGeneration) {
    if (!confirm("Delete this render permanently?")) return;
    try {
      await removeFiles("generated", [g.output_path, g.thumbnail_path]);
      const { error } = await sb.from("video_generations").delete().eq("id", g.id);
      if (error) throw new Error(error.message);
      load();
    } catch (e) { setErr((e as Error).message); }
  }

  if (err && !p) return <Alert tone="bad">{err}</Alert>;
  if (!p) return <Spinner label="Loading project" />;
  const active = jobs.find((j) => j.status === "queued" || j.status === "running" || j.status === "failed");

  return (
    <>
      <PageHeader kicker="Project" title={p.title} description={<span className="flex items-center gap-2"><StatusBadge status={p.status} /> updated {fmtDate(p.updated_at)}</span>}
        action={<div className="flex gap-2">
          <Link href={`/generate?project=${p.id}`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-ink-600 bg-ink-800 px-3.5 text-sm"><Pencil className="size-4" /> Edit</Link>
          <Button variant="primary" onClick={regenerate} loading={busy} disabled={p.status === "queued" || p.status === "processing"}><RefreshCw className="size-4" /> Regenerate</Button>
          <Button variant="danger" onClick={async () => { if (confirm("Delete this project and all renders?")) { await deleteProject(p.id).catch((e) => setErr(e.message)); router.push("/projects"); } }}><Trash className="size-4" /></Button>
        </div>} />
      {err && <div className="mb-4"><Alert tone="bad">{err}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {active && <Card title="Latest job"><JobProgress jobId={active.id} onDone={() => load()} /></Card>}
          <Card title={`Renders (${gens.length})`}>
            {gens.length === 0 ? <p className="text-sm text-ink-400">No renders yet.</p> : (
              <div className="grid gap-4 md:grid-cols-2">
                {gens.map((g) => (
                  <div key={g.id} className="rounded-xl border border-ink-700 p-3">
                    {g.output_path ? <StoredVideo bucket="generated" path={g.output_path} className="w-full" /> : <div className="grid aspect-video place-items-center rounded-lg bg-ink-800 text-xs text-ink-400"><StatusBadge status={g.status} /></div>}
                    <div className="mt-2 flex items-center justify-between">
                      <span className="readout text-xs text-ink-400">{fmtDate(g.created_at)} · {fmtDuration(g.duration_sec)}</span>
                      <div className="flex">
                        {g.output_path && <Button variant="ghost" onClick={() => download(g)}><Download className="size-4" /></Button>}
                        <Button variant="ghost" onClick={() => delGen(g)}><Trash className="size-4" /></Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
        <Card title="Script">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-300">{p.scripts?.body || "—"}</p>
          <p className="readout mt-4 text-xs text-ink-500">{p.settings?.language} · {p.settings?.style} · {p.settings?.emotion} · {p.settings?.aspect} · {p.settings?.resolution}p</p>
        </Card>
      </div>
    </>
  );
}
