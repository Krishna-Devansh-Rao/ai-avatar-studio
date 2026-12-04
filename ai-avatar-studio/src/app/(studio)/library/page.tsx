"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Film } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { signedUrl } from "@/lib/storage";
import type { VideoGeneration } from "@/lib/types";
import { Empty, PageHeader, Spinner, Button } from "@/components/ui";
import { StoredVideo } from "@/components/studio/Media";
import { fmtDate, fmtDuration } from "@/lib/format";

type Row = VideoGeneration & { video_projects: { title: string } | null };

export default function LibraryPage() {
  const sb = supabaseBrowser();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    sb.from("video_generations").select("*, video_projects(title)").eq("status", "completed").order("created_at", { ascending: false })
      .then(({ data }) => setRows((data ?? []) as Row[]));
  }, [sb]);

  async function download(r: Row) {
    const url = await signedUrl("generated", r.output_path!, 600);
    const a = document.createElement("a");
    a.href = `${url}&download=${encodeURIComponent(r.video_projects?.title ?? "video")}.mp4`;
    a.click();
  }

  return (
    <>
      <PageHeader kicker="Archive" title="Video Library" description="Every finished MP4 your twin has produced." />
      {rows === null ? <Spinner label="Loading" /> : rows.length === 0 ? <Empty icon={<Film className="size-6" />} title="No finished videos yet">Generate one in <Link href="/generate" className="text-amber">Script to Video</Link>.</Empty> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r) => (
            <div key={r.id} className="panel p-3">
              <StoredVideo bucket="generated" path={r.output_path} className="aspect-[9/16] max-h-96 w-full object-contain" />
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/projects/${r.project_id}`} className="block truncate text-sm font-medium hover:text-amber">{r.video_projects?.title ?? "Untitled"}</Link>
                  <p className="readout text-xs text-ink-500">{fmtDuration(r.duration_sec)} · {r.width}×{r.height} · {fmtDate(r.created_at)}</p>
                </div>
                <Button variant="ghost" onClick={() => download(r)}><Download className="size-4" /></Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
