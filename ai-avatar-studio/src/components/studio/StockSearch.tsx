"use client";
import { useState } from "react";
import { Search, Play } from "lucide-react";
import { Alert, Button, Input, Segmented, Spinner } from "@/components/ui";

export interface StockItem { id: number; kind: "image" | "video"; preview: string; file: string; attribution: string; page: string; duration?: number }

export function StockSearch({ defaultType = "photos", initialQuery = "", onPick, pickLabel = "Use" }: {
  defaultType?: "photos" | "videos"; initialQuery?: string; onPick: (item: StockItem) => Promise<void> | void; pickLabel?: string;
}) {
  const [q, setQ] = useState(initialQuery);
  const [type, setType] = useState(defaultType);
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [picking, setPicking] = useState<number | null>(null);

  async function search(query = q, t = type) {
    if (!query.trim()) return;
    setLoading(true); setErr(null);
    const r = await fetch(`/api/pexels?${new URLSearchParams({ q: query, type: t })}`);
    const j = await r.json();
    setLoading(false);
    if (!r.ok) { setErr(j.error); setItems(null); return; }
    setItems(j.items);
  }

  return (
    <div className="space-y-3">
      <form onSubmit={(e) => { e.preventDefault(); search(); }} className="flex flex-wrap gap-2">
        <Input placeholder="Search Pexels (e.g. modern office)" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-48 flex-1" />
        <Segmented value={type} onChange={(t) => { setType(t); if (q) search(q, t); }} options={[{ value: "photos", label: "Photos" }, { value: "videos", label: "Videos" }]} />
        <Button type="submit"><Search className="size-4" /> Search</Button>
      </form>
      {err && <Alert tone="warn">{err}</Alert>}
      {loading && <Spinner label="Searching" />}
      {items && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          {items.map((it) => (
            <div key={it.id} className="group relative overflow-hidden rounded-lg border border-ink-700">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.preview} alt="" className="aspect-video w-full object-cover" />
              {it.kind === "video" && <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 readout text-[10px]"><Play className="size-2.5" />{it.duration}s</span>}
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/90 to-transparent p-1.5 opacity-0 transition group-hover:opacity-100">
                <a href={it.page} target="_blank" rel="noreferrer" className="truncate text-[10px] text-ink-300">{it.attribution}</a>
                <Button variant="primary" className="h-7 px-2 text-xs" loading={picking === it.id}
                  onClick={async () => { setPicking(it.id); try { await onPick(it); } finally { setPicking(null); } }}>{pickLabel}</Button>
              </div>
            </div>
          ))}
          {items.length === 0 && <p className="text-sm text-ink-400">No results.</p>}
        </div>
      )}
      <p className="text-[11px] text-ink-500">Stock media from <a href="https://www.pexels.com" target="_blank" rel="noreferrer" className="underline">Pexels</a> (free to use). Attribution is saved with each asset.</p>
    </div>
  );
}
