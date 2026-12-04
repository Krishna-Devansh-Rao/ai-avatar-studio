"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ScanFace } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AnalysisEvent, AnalysisSummary, TimelinePoint } from "@/lib/media/analyze";
import type { AvatarProfile } from "@/lib/types";
import { Card, Empty, Field, PageHeader, Select, Spinner } from "@/components/ui";
import { AnalysisReport } from "@/components/studio/AnalysisReport";
import { AnalysisRunner } from "@/components/studio/AnalysisRunner";
import { StoredVideo } from "@/components/studio/Media";
import { fmtDate } from "@/lib/format";

interface Row { id: string; summary: AnalysisSummary; timeline: TimelinePoint[]; events: AnalysisEvent[]; created_at: string }

function AnalysisInner() {
  const sb = supabaseBrowser();
  const params = useSearchParams();
  const router = useRouter();
  const [avatars, setAvatars] = useState<AvatarProfile[] | null>(null);
  const avatarId = params.get("avatar") ?? avatars?.find((a) => a.training_video_path)?.id ?? null;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    sb.from("avatar_profiles").select("*").order("created_at", { ascending: false }).then(({ data }) => setAvatars((data ?? []) as AvatarProfile[]));
  }, [sb]);
  useEffect(() => {
    if (!avatarId) return;
    setRows(null);
    sb.from("facial_analysis").select("id,summary,timeline,events,created_at").eq("avatar_id", avatarId).order("created_at", { ascending: false })
      .then(({ data }) => { setRows((data ?? []) as Row[]); setActive(data?.[0]?.id ?? null); });
  }, [avatarId, sb, tick]);

  const avatar = avatars?.find((a) => a.id === avatarId);
  const row = rows?.find((r) => r.id === active);

  return (
    <>
      <PageHeader kicker="MediaPipe" title="Video Analysis"
        description="Facial landmarks, gaze, blinks, head pose, expressions, mouth movement, hands and posture from your training footage, with timestamps. Stored as your motion & presentation profile." />
      {avatars === null ? <Spinner label="Loading" /> : !avatars.some((a) => a.training_video_path) ? (
        <Empty icon={<ScanFace className="size-6" />} title="No training video yet">Upload one in <Link href="/avatar" className="text-amber">My Avatar</Link> first.</Empty>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
            <Card>
              <Field label="Avatar">
                <Select value={avatarId ?? ""} onChange={(e) => router.replace(`/analysis?avatar=${e.target.value}`)}>
                  {avatars.filter((a) => a.training_video_path).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </Field>
              {avatar && <StoredVideo bucket="uploads" path={avatar.training_video_path} className="mt-4 aspect-video w-full" />}
              {rows && rows.length > 0 && (
                <div className="mt-4">
                  <p className="label-caps mb-2">Report history</p>
                  {rows.map((r) => (
                    <button key={r.id} onClick={() => setActive(r.id)} className={`block w-full rounded-md px-2 py-1.5 text-left text-xs ${r.id === active ? "bg-ink-800 text-ink-100" : "text-ink-400 hover:text-ink-200"}`}>
                      {fmtDate(r.created_at)}
                    </button>
                  ))}
                </div>
              )}
              {avatar && (
                <div className="mt-5 border-t border-ink-700 pt-4">
                  <AnalysisRunner avatarId={avatar.id} videoPath={avatar.training_video_path!} onSaved={() => setTick((t) => t + 1)} />
                </div>
              )}
            </Card>
            <Card title="Analysis report">
              {rows === null ? <Spinner label="Loading report" /> : row
                ? <AnalysisReport summary={row.summary} timeline={row.timeline} events={row.events} />
                : <p className="text-sm text-ink-400">No analysis yet for this avatar. Run one on the left.</p>}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

export default function AnalysisPage() {
  return <Suspense><AnalysisInner /></Suspense>;
}
