"use client";
import { useCallback, useEffect, useState } from "react";
import { Trash, Lightbulb } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { removeFiles, uploadUserFile } from "@/lib/storage";
import { suggestBrollKeywords } from "@/lib/script";
import type { BrollAsset, Lang } from "@/lib/types";
import { Alert, Button, Field, Input, Spinner } from "@/components/ui";
import { StockSearch, type StockItem } from "./StockSearch";
import { FileDrop } from "./FileDrop";
import { fmtDuration } from "@/lib/format";

/** Manual B-roll placement. Suggestions are shown but never inserted automatically. */
export function BrollPanel({ projectId, script, lang, estimatedSec }: { projectId: string; script: string; lang: Lang; estimatedSec: number }) {
  const sb = supabaseBrowser();
  const [items, setItems] = useState<BrollAsset[] | null>(null);
  const [start, setStart] = useState(0);
  const [dur, setDur] = useState(3);
  const [query, setQuery] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [showSuggest, setShowSuggest] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb.from("broll_assets").select("*").eq("project_id", projectId).order("start_sec");
    setItems((data ?? []) as BrollAsset[]);
  }, [sb, projectId]);
  useEffect(() => { load(); }, [load]);

  const overlaps = (s: number, d: number) => (items ?? []).some((b) => b.start_sec != null && s < Number(b.start_sec) + Number(b.duration_sec) && Number(b.start_sec) < s + d);

  async function add(row: Partial<BrollAsset>) {
    setErr(null);
    if (start + dur > estimatedSec + 1) return setErr(`Clip ends at ${start + dur}s but the video is ~${estimatedSec}s long.`);
    if (overlaps(start, dur)) return setErr("This overlaps another B-roll clip. Change the start time.");
    const { data: auth } = await sb.auth.getUser();
    const { error } = await sb.from("broll_assets").insert({ user_id: auth.user!.id, project_id: projectId, start_sec: start, duration_sec: dur, ...row });
    if (error) return setErr(error.message);
    load();
  }

  async function del(b: BrollAsset) {
    if (b.source === "upload") await removeFiles("uploads", [b.storage_path]).catch(() => {});
    await sb.from("broll_assets").delete().eq("id", b.id);
    load();
  }

  const suggestions = showSuggest ? suggestBrollKeywords(script, lang, estimatedSec) : [];

  return (
    <div className="space-y-4">
      {items === null ? <Spinner /> : items.length > 0 ? (
        <ul className="divide-y divide-ink-700 rounded-lg border border-ink-700 text-sm">
          {items.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-3 py-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {b.preview_url ? <img src={b.preview_url} alt="" className="h-9 w-16 rounded object-cover" /> : <div className="h-9 w-16 rounded bg-ink-800" />}
              <span className="readout text-xs">{fmtDuration(Number(b.start_sec))} → {fmtDuration(Number(b.start_sec) + Number(b.duration_sec))}</span>
              <span className="flex-1 truncate text-xs text-ink-400">{b.keyword ?? b.source}</span>
              <button onClick={() => del(b)} className="text-ink-500 hover:text-tally"><Trash className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-ink-400">No B-roll placed. Your avatar stays on screen the whole time.</p>}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Start at (s)"><Input type="number" min={0} step={0.5} value={start} onChange={(e) => setStart(Number(e.target.value))} /></Field>
        <Field label="Duration (s)"><Input type="number" min={1} max={15} step={0.5} value={dur} onChange={(e) => setDur(Number(e.target.value))} /></Field>
      </div>
      {err && <Alert tone="bad">{err}</Alert>}

      <div>
        <Button variant="ghost" onClick={() => setShowSuggest((s) => !s)}><Lightbulb className="size-4" /> {showSuggest ? "Hide" : "Show"} script-based suggestions</Button>
        {showSuggest && (
          <ul className="mt-2 space-y-1.5">
            {suggestions.length === 0 && <li className="text-xs text-ink-400">Write a longer script to get suggestions.</li>}
            {suggestions.map((s, i) => (
              <li key={i} className="flex items-center justify-between gap-3 rounded-md bg-ink-900 px-3 py-2 text-xs">
                <span className="min-w-0 truncate text-ink-400"><span className="readout text-ink-300">{fmtDuration(s.start_sec)}</span> · {s.sentence}</span>
                <button className="shrink-0 text-amber" onClick={() => { setQuery(s.keyword); setStart(s.start_sec); setDur(s.duration_sec); }}>Search “{s.keyword}”</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <StockSearch key={query} defaultType="videos" initialQuery={query} pickLabel={`Place at ${start}s`}
        onPick={(it: StockItem) => add({ source: "pexels", remote_url: it.file, preview_url: it.preview, attribution: it.attribution, keyword: query || null })} />
      <FileDrop kind="video" label="Or upload your own B-roll clip" onFile={async (f) => {
        try { const path = await uploadUserFile("uploads", `broll/${projectId}`, f, "video"); await add({ source: "upload", storage_path: path, keyword: f.name }); }
        catch (e) { setErr((e as Error).message); }
      }} />
    </div>
  );
}
