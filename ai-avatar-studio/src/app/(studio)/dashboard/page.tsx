import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { Card, PageHeader, StatusBadge, Badge } from "@/components/ui";
import { fmtDate, fmtDuration } from "@/lib/format";
import { Clapperboard, ArrowRight } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const { supabase, user } = await requireUser();
  if (!user) return null;

  const [gens, avatars, voices, projects, active, failed, usage, worker] = await Promise.all([
    supabase.from("video_generations").select("duration_sec").eq("status", "completed"),
    supabase.from("avatar_profiles").select("id,status"),
    supabase.from("voice_profiles").select("id,status"),
    supabase.from("video_projects").select("id,title,status,updated_at").order("updated_at", { ascending: false }).limit(6),
    supabase.from("generation_jobs").select("id,type,status,stage,progress,created_at").in("status", ["queued", "running"]).order("created_at"),
    supabase.from("generation_jobs").select("id,type,error,finished_at,project_id").eq("status", "failed").order("updated_at", { ascending: false }).limit(5),
    supabase.from("api_usage").select("provider,units,unit_type,estimated_cost_usd"),
    supabase.from("worker_heartbeats").select("worker_id,last_seen,info").order("last_seen", { ascending: false }).limit(1),
  ]);

  const totalVideos = gens.data?.length ?? 0;
  const totalSec = (gens.data ?? []).reduce((a, g) => a + Number(g.duration_sec ?? 0), 0);
  const readyAvatars = (avatars.data ?? []).filter((a) => a.status === "ready").length;
  const readyVoices = (voices.data ?? []).filter((v) => v.status === "ready").length;
  const gpuSec = (usage.data ?? []).filter((u) => u.unit_type === "gpu_seconds").reduce((a, u) => a + Number(u.units), 0);
  const cost = (usage.data ?? []).reduce((a, u) => a + Number(u.estimated_cost_usd), 0);
  const byProvider = new Map<string, number>();
  (usage.data ?? []).forEach((u) => byProvider.set(`${u.provider} · ${u.unit_type}`, (byProvider.get(`${u.provider} · ${u.unit_type}`) ?? 0) + Number(u.units)));
  const w = worker.data?.[0];
  const workerOnline = w && Date.now() - new Date(w.last_seen).getTime() < 90_000;

  const stats = [
    { label: "Videos generated", value: String(totalVideos) },
    { label: "Total duration", value: fmtDuration(totalSec) },
    { label: "Avatars ready", value: `${readyAvatars}/${avatars.data?.length ?? 0}` },
    { label: "Voice profiles ready", value: `${readyVoices}/${voices.data?.length ?? 0}` },
    { label: "Processing jobs", value: String(active.data?.length ?? 0) },
    { label: "Failed jobs", value: String(failed.data?.length ?? 0) },
    { label: "GPU time used", value: `${(gpuSec / 60).toFixed(1)} min` },
    { label: "Est. generation cost", value: `$${cost.toFixed(2)}` },
  ];

  const nextStep =
    !avatars.data?.length ? { href: "/avatar", text: "Create your avatar" }
    : !readyAvatars ? { href: "/avatar", text: "Finish preparing your avatar" }
    : !readyVoices ? { href: "/voice", text: "Clone your voice" }
    : { href: "/generate", text: "Write a script and generate a video" };

  return (
    <>
      <PageHeader
        kicker="Control room"
        title="Dashboard"
        description="Everything your digital twin has produced, and what's rendering right now."
        action={
          <Link href={nextStep.href} className="inline-flex h-9 items-center gap-2 rounded-lg bg-amber px-4 text-sm font-semibold text-ink-950 hover:brightness-110">
            <Clapperboard className="size-4" /> {nextStep.text}
          </Link>
        }
      />

      <div className="mb-6 flex items-center gap-3 rounded-xl border border-ink-700 bg-ink-900 px-4 py-3 text-sm">
        <span className={`size-2 rounded-full ${workerOnline ? "bg-signal shadow-[0_0_10px] shadow-signal" : "bg-ink-500"}`} />
        {workerOnline ? (
          <span>GPU worker <b className="readout">{w!.worker_id}</b> online · {String((w!.info as Record<string, unknown>)?.gpu ?? "GPU")}</span>
        ) : (
          <span className="text-ink-300">No GPU worker online. Jobs will wait in the queue until you start one. <Link href="/settings/api" className="text-amber">How to start →</Link></span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s, i) => (
          <div key={s.label} className="panel animate-rise p-4" style={{ animationDelay: `${i * 30}ms` }}>
            <p className="label-caps">{s.label}</p>
            <p className="readout mt-2 text-2xl font-medium">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card title="Recent projects" action={<Link href="/projects" className="text-sm text-ink-400 hover:text-ink-100">All projects</Link>}>
          {projects.data?.length ? (
            <ul className="divide-y divide-ink-700">
              {projects.data.map((p) => (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-amber">
                    <span className="truncate">{p.title}</span>
                    <span className="flex shrink-0 items-center gap-3 text-xs text-ink-400">{fmtDate(p.updated_at)} <StatusBadge status={p.status} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-400">No projects yet.</p>}
        </Card>

        <div className="space-y-6">
          <Card title="Processing jobs">
            {active.data?.length ? (
              <ul className="space-y-3">
                {active.data.map((j) => (
                  <li key={j.id} className="flex items-center justify-between text-sm">
                    <span className="readout text-ink-300">{j.type} · {j.stage ?? "—"}</span>
                    <span className="flex items-center gap-2"><span className="readout text-xs">{j.progress}%</span><StatusBadge status={j.status} /></span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-400">Queue is empty.</p>}
          </Card>
          <Card title="Failed jobs">
            {failed.data?.length ? (
              <ul className="space-y-3 text-sm">
                {failed.data.map((j) => (
                  <li key={j.id}>
                    <Link href={j.project_id ? `/projects/${j.project_id}` : "#"} className="flex items-center gap-2">
                      <Badge tone="bad">{j.type}</Badge><span className="truncate text-ink-300">{j.error}</span><ArrowRight className="size-3 shrink-0" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-400">No failures.</p>}
          </Card>
          <Card title="API & compute usage">
            {byProvider.size ? (
              <ul className="readout space-y-1.5 text-sm">
                {[...byProvider.entries()].map(([k, v]) => (
                  <li key={k} className="flex justify-between"><span className="text-ink-400">{k}</span><span>{Math.round(v).toLocaleString()}</span></li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-400">No usage recorded yet.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
