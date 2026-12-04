"use client";
import { useCallback, useEffect, useState } from "react";
import { Trash, Monitor, Smartphone, Square as SquareIcon } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { removeFiles, uploadUserFile } from "@/lib/storage";
import type { Background, Aspect } from "@/lib/types";
import { Alert, Card, PageHeader, Segmented, Spinner } from "@/components/ui";
import { FileDrop } from "@/components/studio/FileDrop";
import { StockSearch, type StockItem } from "@/components/studio/StockSearch";
import { BackgroundView } from "@/components/studio/BackgroundTile";
import { StoredImage } from "@/components/studio/Media";
import { cn } from "@/lib/format";

const PRESETS = [
  { name: "Plain charcoal", color: "#141418", category: "Plain background" },
  { name: "Plain white", color: "#F4F4F2", category: "Plain background" },
  { name: "Minimal studio — warm", color: "gradient:#2a2420,#0d0c0b", category: "Minimal studio" },
  { name: "Minimal studio — cool", color: "gradient:#1d2733,#0a0d12", category: "Minimal studio" },
  { name: "Technology — indigo", color: "gradient:#1b1446,#05040f", category: "Technology background" },
  { name: "Educational — soft green", color: "gradient:#dfe9de,#b9cdb6", category: "Educational background" },
];
const CATEGORIES = ["Professional office", "Podcast studio", "Modern room", "Technology background", "Educational background", "Minimal studio"];

export default function BackgroundsPage() {
  const sb = supabaseBrowser();
  const [items, setItems] = useState<Background[] | null>(null);
  const [preview, setPreview] = useState<Background | null>(null);
  const [aspect, setAspect] = useState<Aspect>("9:16");
  const [avatarPhoto, setAvatarPhoto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const { data } = await sb.from("backgrounds").select("*").order("created_at", { ascending: false });
    setItems((data ?? []) as Background[]);
  }, [sb]);
  useEffect(() => {
    load();
    sb.from("avatar_profiles").select("photo_path").not("photo_path", "is", null).limit(1).then(({ data }) => setAvatarPhoto(data?.[0]?.photo_path ?? null));
  }, [load, sb]);

  async function insert(row: Partial<Background>) {
    const { data: auth } = await sb.auth.getUser();
    const { data, error } = await sb.from("backgrounds").insert({ user_id: auth.user!.id, ...row }).select("*").single();
    if (error) throw new Error(error.message);
    await load();
    setPreview(data as Background);
  }

  async function upload(f: File, kind: "image" | "video") {
    setBusy(true); setErr(null);
    try {
      const path = await uploadUserFile("backgrounds", "bg", f, kind);
      await insert({ name: f.name.replace(/\.[^.]+$/, ""), kind, source: "upload", storage_path: path, category: "Custom upload" });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function pickStock(it: StockItem) {
    try {
      await insert({ name: query || "Pexels", kind: it.kind, source: "pexels", remote_url: it.file, preview_url: it.preview, attribution: it.attribution, category: query || "Stock" });
    } catch (e) { setErr((e as Error).message); }
  }

  async function del(b: Background) {
    if (!confirm(`Delete background "${b.name}"?`)) return;
    try {
      if (b.source === "upload") await removeFiles("backgrounds", [b.storage_path]);
      const { error } = await sb.from("backgrounds").delete().eq("id", b.id);
      if (error) throw new Error(error.message);
      if (preview?.id === b.id) setPreview(null);
      load();
    } catch (e) { setErr((e as Error).message); }
  }

  const frame = aspect === "9:16" ? "aspect-[9/16] max-h-[520px]" : aspect === "1:1" ? "aspect-square max-h-[460px]" : "aspect-video";

  return (
    <>
      <PageHeader kicker="Set design" title="Background Studio"
        description="Choose what appears behind you. The worker separates you from your training footage with MediaPipe segmentation (or a green-screen key) and composites you onto this background." />
      {err && <div className="mb-4"><Alert tone="bad">{err}</Alert></div>}
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card title="Presets" subtitle="Solid and gradient backgrounds rendered by the worker — no download needed.">
            <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
              {PRESETS.map((p) => (
                <button key={p.name} onClick={() => insert({ name: p.name, kind: "color", source: "preset", color: p.color, category: p.category }).catch((e) => setErr(e.message))}
                  className="group text-left">
                  <BackgroundView bg={{ kind: "color", color: p.color } as Background} className="aspect-[4/5] rounded-lg border border-ink-700 group-hover:border-amber/60" />
                  <p className="mt-1 truncate text-[11px] text-ink-400">{p.name}</p>
                </button>
              ))}
            </div>
          </Card>
          <Card title="Stock backgrounds" subtitle="Professional office, podcast studio, modern room and more, from Pexels.">
            <div className="mb-3 flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => (
                <button key={c} onClick={() => setQuery(c)} className={cn("rounded-full border px-2.5 py-1 text-xs", query === c ? "border-amber text-amber" : "border-ink-600 text-ink-300 hover:border-ink-500")}>{c}</button>
              ))}
            </div>
            <StockSearch key={query} initialQuery={query} onPick={pickStock} pickLabel="Add" />
          </Card>
          <Card title="Upload your own">
            <div className="grid gap-3 md:grid-cols-2">
              <FileDrop kind="image" label="Custom image" onFile={(f) => upload(f, "image")} disabled={busy} />
              <FileDrop kind="video" label="Custom video (loops)" onFile={(f) => upload(f, "video")} disabled={busy} />
            </div>
            <p className="mt-3 text-xs text-ink-500">Green screen replacement: if you recorded your training video in front of a green screen, choose “Green screen key” as the keying method in Script to Video for a cleaner edge.</p>
          </Card>
          <Card title="My backgrounds">
            {items === null ? <Spinner /> : items.length === 0 ? <p className="text-sm text-ink-400">Add a preset, stock image or upload to build your library.</p> : (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {items.map((b) => (
                  <div key={b.id} className={cn("group relative overflow-hidden rounded-lg border", preview?.id === b.id ? "border-amber" : "border-ink-700")}>
                    <button onClick={() => setPreview(b)} className="block w-full"><BackgroundView bg={b} className="aspect-video" /></button>
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                      <span className="truncate text-xs">{b.name}</span>
                      <button onClick={() => del(b)} className="text-ink-500 hover:text-tally"><Trash className="size-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
        <div className="xl:sticky xl:top-8 xl:self-start">
          <Card title="Preview" action={<Segmented value={aspect} onChange={setAspect} options={[
            { value: "9:16", label: <Smartphone className="size-3.5" /> }, { value: "16:9", label: <Monitor className="size-3.5" /> }, { value: "1:1", label: <SquareIcon className="size-3.5" /> }]} />}>
            <BackgroundView bg={preview} className={cn("mx-auto rounded-xl border border-ink-700", frame)}>
              <div className="absolute inset-x-[18%] bottom-0 top-[22%] overflow-hidden rounded-t-[45%] opacity-90">
                {avatarPhoto ? <StoredImage bucket="uploads" path={avatarPhoto} className="size-full rounded-none" /> : <div className="size-full bg-ink-950/70" />}
              </div>
            </BackgroundView>
            <p className="mt-3 text-xs text-ink-400">{preview ? `${preview.name}${preview.attribution ? ` · ${preview.attribution}` : ""}` : "Select a background to preview it."}</p>
            <p className="mt-1 text-[11px] text-ink-500">Approximate placement preview using your avatar photo. Final framing comes from your training video.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
