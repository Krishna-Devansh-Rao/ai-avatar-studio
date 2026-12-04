"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Pencil, Trash, Plus, FolderKanban } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { duplicateProject, deleteProject } from "@/lib/projects";
import type { VideoProject } from "@/lib/types";
import { Alert, Button, Empty, Input, PageHeader, Spinner, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export default function ProjectsPage() {
  const sb = supabaseBrowser();
  const router = useRouter();
  const [rows, setRows] = useState<(VideoProject & { gens: number })[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await sb.from("video_projects").select("*, video_generations(count)").order("updated_at", { ascending: false });
    if (error) return setErr(error.message);
    setRows((data ?? []).map((p) => ({ ...p, gens: (p.video_generations as { count: number }[])[0]?.count ?? 0 })) as (VideoProject & { gens: number })[]);
  }, [sb]);
  useEffect(() => { load(); }, [load]);

  async function rename(id: string) {
    const { error } = await sb.from("video_projects").update({ title: name.trim() || "Untitled project" }).eq("id", id);
    if (error) setErr(error.message);
    setEditing(null); load();
  }
  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id); setErr(null);
    try { await fn(); await load(); } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }

  return (
    <>
      <PageHeader kicker="Projects" title="My Projects" description="Scripts, settings and every render, kept together. Original uploads stay separate from generated files."
        action={<Link href="/generate" className="inline-flex h-9 items-center gap-2 rounded-lg bg-amber px-4 text-sm font-semibold text-ink-950"><Plus className="size-4" /> New project</Link>} />
      {err && <div className="mb-4"><Alert tone="bad">{err}</Alert></div>}
      {rows === null ? <Spinner label="Loading" /> : rows.length === 0 ? <Empty icon={<FolderKanban className="size-6" />} title="No projects yet">Create one in Script to Video.</Empty> : (
        <div className="panel divide-y divide-ink-700">
          {rows.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                {editing === p.id ? (
                  <form onSubmit={(e) => { e.preventDefault(); rename(p.id); }} className="flex gap-2">
                    <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="max-w-sm" />
                    <Button type="submit">Save</Button><Button variant="ghost" type="button" onClick={() => setEditing(null)}>Cancel</Button>
                  </form>
                ) : (
                  <Link href={`/projects/${p.id}`} className="font-medium hover:text-amber">{p.title}</Link>
                )}
                <p className="readout mt-0.5 text-xs text-ink-500">{p.settings?.aspect ?? "—"} · {p.gens} render{p.gens === 1 ? "" : "s"} · updated {fmtDate(p.updated_at)}</p>
              </div>
              <StatusBadge status={p.status} />
              <div className="flex">
                <Button variant="ghost" title="Rename" onClick={() => { setEditing(p.id); setName(p.title); }}><Pencil className="size-4" /></Button>
                <Button variant="ghost" title="Duplicate" loading={busy === p.id} onClick={() => run(p.id, async () => router.push(`/generate?project=${await duplicateProject(p.id)}`))}><Copy className="size-4" /></Button>
                <Button variant="ghost" title="Delete" onClick={() => confirm(`Delete "${p.title}" and all its rendered videos? This cannot be undone.`) && run(p.id, () => deleteProject(p.id))}><Trash className="size-4" /></Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
