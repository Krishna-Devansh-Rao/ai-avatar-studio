"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash, UserRound, Sparkles, ScanFace } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { removeFiles, uploadUserFile } from "@/lib/storage";
import { validateTrainingVideo, type VideoValidation } from "@/lib/media/validateVideo";
import { overall } from "@/lib/media/audio";
import type { AvatarProfile } from "@/lib/types";
import { Alert, Badge, Button, Card, Empty, Field, Input, PageHeader, Progress, Segmented, Select, Spinner, StatusBadge } from "@/components/ui";
import { FileDrop } from "@/components/studio/FileDrop";
import { Recorder } from "@/components/studio/Recorder";
import { ChecksList } from "@/components/studio/Checks";
import { StoredImage, StoredVideo } from "@/components/studio/Media";
import { AnalysisRunner } from "@/components/studio/AnalysisRunner";
import { JobProgress } from "@/components/studio/JobProgress";
import { cn } from "@/lib/format";

function Step({ n, title, done, children, active }: { n: number; title: string; done?: boolean; active?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("relative border-l pl-6 pb-8", done ? "border-signal/40" : "border-ink-700")}>
      <span className={cn("absolute -left-[13px] top-0 grid size-6 place-items-center rounded-full border readout text-[11px]",
        done ? "border-signal bg-signal/15 text-signal" : active ? "border-amber bg-amber/15 text-amber" : "border-ink-600 bg-ink-900 text-ink-400")}>{n}</span>
      <h3 className="mb-3 font-medium leading-6">{title}</h3>
      {children}
    </div>
  );
}

export default function AvatarPage() {
  const sb = supabaseBrowser();
  const [avatars, setAvatars] = useState<AvatarProfile[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await sb.from("avatar_profiles").select("*").order("created_at", { ascending: false });
    if (error) return setLoadError(error.message);
    setAvatars(data as AvatarProfile[]);
    setSelected((s) => s ?? data?.[0]?.id ?? null);
  }, [sb]);
  useEffect(() => { load(); }, [load]);

  const current = avatars?.find((a) => a.id === selected) ?? null;

  return (
    <>
      <PageHeader kicker="Onboarding" title="My Avatar"
        description="Upload a photo and a short talking video once. We validate it, analyze your movement, and build the base clip your digital twin speaks from." />
      {loadError && <Alert tone="bad">{loadError}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <div className="space-y-3">
          <NewAvatar onCreated={(id) => { setSelected(id); load(); }} />
          {avatars === null ? <Spinner label="Loading" /> : avatars.map((a) => (
            <button key={a.id} onClick={() => setSelected(a.id)}
              className={cn("panel flex w-full items-center gap-3 p-3 text-left transition", selected === a.id && "border-amber/50")}>
              <div className="size-11 shrink-0 overflow-hidden rounded-lg bg-ink-800">
                {a.photo_path ? <StoredImage bucket="uploads" path={a.photo_path} className="size-11" /> : <UserRound className="m-3 size-5 text-ink-500" />}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{a.name}</p>
                <StatusBadge status={a.status} />
              </div>
            </button>
          ))}
        </div>
        {current ? <AvatarWizard key={current.id} avatar={current} reload={load} onDeleted={() => { setSelected(null); load(); }} />
          : avatars?.length === 0 ? <Empty icon={<UserRound className="size-6" />} title="No avatar yet">Create one on the left to begin.</Empty> : null}
      </div>
    </>
  );
}

function NewAvatar({ onCreated }: { onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("My Avatar");
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    const sb = supabaseBrowser();
    const { data: auth } = await sb.auth.getUser();
    const { data, error } = await sb.from("avatar_profiles").insert({ user_id: auth.user!.id, name, consent_confirmed: consent }).select("id").single();
    setBusy(false);
    if (error) return setErr(error.message);
    setOpen(false);
    onCreated(data.id);
  }
  if (!open) return <Button className="w-full" onClick={() => setOpen(true)}><Plus className="size-4" /> New avatar</Button>;
  return (
    <div className="panel space-y-3 p-4">
      <Field label="Avatar name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <label className="flex gap-2 text-xs text-ink-300">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
        This is my own face, or I have written permission from the person shown to create their digital likeness.
      </label>
      {err && <Alert tone="bad">{err}</Alert>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={!consent || !name.trim()} loading={busy} onClick={create}>Create</Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}

function AvatarWizard({ avatar, reload, onDeleted }: { avatar: AvatarProfile; reload: () => void; onDeleted: () => void }) {
  const sb = supabaseBrowser();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<"upload" | "record">("upload");
  const [pending, setPending] = useState<{ file: File; source: "upload" | "camera" } | null>(null);
  const [validation, setValidation] = useState<VideoValidation | null>(null);
  const [vProgress, setVProgress] = useState<{ p: number; m: string } | null>(null);
  const [localVideo, setLocalVideo] = useState<File | null>(null);
  const [session, setSession] = useState<{ id: string; validation: VideoValidation } | null>(null);
  const [analysis, setAnalysis] = useState<{ face_visible_pct: number; blink_rate_per_min: number; best_segments: unknown[] } | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  useEffect(() => {
    sb.from("avatar_training_sessions").select("id,validation").eq("avatar_id", avatar.id).order("created_at", { ascending: false }).limit(1)
      .then(({ data }) => data?.[0] && setSession(data[0] as { id: string; validation: VideoValidation }));
    sb.from("facial_analysis").select("summary").eq("avatar_id", avatar.id).order("created_at", { ascending: false }).limit(1)
      .then(({ data }) => data?.[0] && setAnalysis(data[0].summary));
    sb.from("generation_jobs").select("id,status").eq("type", "avatar_prepare").contains("payload", { avatar_id: avatar.id })
      .order("created_at", { ascending: false }).limit(1)
      .then(({ data }) => data?.[0] && ["queued", "running", "failed"].includes(data[0].status) && setJobId(data[0].id));
  }, [avatar.id, sb]);

  async function uploadPhoto(f: File) {
    setBusy("photo"); setErr(null);
    try {
      const path = await uploadUserFile("uploads", `avatars/${avatar.id}`, f, "image");
      const old = avatar.photo_path;
      const { error } = await sb.from("avatar_profiles").update({ photo_path: path }).eq("id", avatar.id);
      if (error) throw new Error(error.message);
      if (old) await removeFiles("uploads", [old]);
      reload();
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }

  async function validate(file: File, source: "upload" | "camera") {
    setPending({ file, source }); setValidation(null); setErr(null);
    try {
      const v = await validateTrainingVideo(file, (p, m) => setVProgress({ p, m }));
      setValidation(v);
    } catch (e) { setErr((e as Error).message); }
    setVProgress(null);
  }

  async function uploadVideo() {
    if (!pending || !validation) return;
    setBusy("video"); setErr(null);
    try {
      const path = await uploadUserFile("uploads", `avatars/${avatar.id}`, pending.file, "video");
      const { data: auth } = await sb.auth.getUser();
      const { data: s, error: e1 } = await sb.from("avatar_training_sessions").insert({
        user_id: auth.user!.id, avatar_id: avatar.id, video_path: path, source: pending.source,
        duration_sec: validation.duration, width: validation.width, height: validation.height, validation,
      }).select("id").single();
      if (e1) throw new Error(e1.message);
      const { error: e2 } = await sb.from("avatar_profiles").update({ training_video_path: path, status: "uploaded", validation }).eq("id", avatar.id);
      if (e2) throw new Error(e2.message);
      setSession({ id: s.id, validation });
      setLocalVideo(pending.file);
      setPending(null); setValidation(null); setAnalysis(null);
      reload();
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }

  async function prepare() {
    setBusy("prepare"); setErr(null);
    const r = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "avatar_prepare", avatar_id: avatar.id }) });
    const j = await r.json();
    setBusy(null);
    if (!r.ok) return setErr(j.error);
    setJobId(j.job_id);
  }

  async function del() {
    if (!confirm(`Delete "${avatar.name}" and all of its uploaded and generated files? This cannot be undone.`)) return;
    setBusy("delete");
    try {
      const { data: sessions } = await sb.from("avatar_training_sessions").select("video_path").eq("avatar_id", avatar.id);
      await removeFiles("uploads", [avatar.photo_path, avatar.training_video_path, ...(sessions ?? []).map((s) => s.video_path)]);
      await removeFiles("generated", [avatar.base_video_path]);
      const { error } = await sb.from("avatar_profiles").delete().eq("id", avatar.id);
      if (error) throw new Error(error.message);
      onDeleted();
    } catch (e) { setErr((e as Error).message); setBusy(null); }
  }

  const level = validation ? overall(validation.checks) : null;
  const hasVideo = Boolean(avatar.training_video_path);
  const analyzed = Boolean(analysis);

  return (
    <Card title={<span className="flex items-center gap-2">{avatar.name} <StatusBadge status={avatar.status} /></span>}
      action={<Button variant="ghost" onClick={del} loading={busy === "delete"}><Trash className="size-4" /></Button>}>
      {err && <div className="mb-4"><Alert tone="bad">{err}</Alert></div>}
      {avatar.error && avatar.status === "failed" && <div className="mb-4"><Alert tone="bad" title="Last preparation failed">{avatar.error}</Alert></div>}

      <div className="ml-3 mt-2">
        <Step n={1} title="High-quality photograph" done={Boolean(avatar.photo_path)} active>
          <div className="flex flex-wrap items-start gap-4">
            {avatar.photo_path && <StoredImage bucket="uploads" path={avatar.photo_path} className="h-36 w-28" />}
            <div className="min-w-60 flex-1">
              <FileDrop kind="image" onFile={uploadPhoto} disabled={busy === "photo"}
                label={avatar.photo_path ? "Replace photo" : "Upload a front-facing photo"}
                hint="Even light, neutral background, face and shoulders visible · JPG/PNG/WebP" />
              {busy === "photo" && <Spinner label="Uploading" />}
            </div>
          </div>
        </Step>

        <Step n={2} title="Training video" done={hasVideo} active={!hasVideo}>
          {hasVideo && !pending && (
            <div className="mb-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <StoredVideo bucket="uploads" path={avatar.training_video_path} className="aspect-video w-full" />
              {session?.validation?.checks && <ChecksList checks={session.validation.checks} />}
            </div>
          )}
          <details open={!hasVideo} className="group">
            <summary className="mb-3 cursor-pointer text-sm text-ink-400 hover:text-ink-200">{hasVideo ? "Replace training video" : "Add a training video"}</summary>
            <div className="mb-3 rounded-lg border border-ink-700 bg-ink-900 p-3 text-xs leading-relaxed text-ink-400">
              <b className="text-ink-200">Recording tips:</b> 30–90 seconds of natural talking (under 50 MB) · camera at eye level · face the camera ·
              soft light in front of you · quiet room · stay roughly still from the chest up · keep your mouth closed for a second at the start and end.
            </div>
            <Segmented value={mode} onChange={setMode} options={[{ value: "upload", label: "Upload file" }, { value: "record", label: "Record with camera" }]} />
            <div className="mt-3">
              {mode === "upload"
                ? <FileDrop kind="video" onFile={(f) => validate(f, "upload")} label="Drop your training video" />
                : <Recorder kind="video" maxSeconds={90} onRecorded={(f) => validate(f, "camera")} />}
            </div>
            {vProgress && <div className="mt-4 space-y-1.5"><Progress value={vProgress.p} live /><p className="readout text-xs text-ink-400">{vProgress.m}</p></div>}
            {validation && (
              <div className="mt-4 space-y-3">
                <div className="flex items-center gap-2"><span className="label-caps">Validation</span>
                  <Badge tone={level === "pass" ? "ok" : level === "warn" ? "warn" : "bad"}>{level}</Badge></div>
                <ChecksList checks={validation.checks} />
                {level === "fail" && <Alert tone="warn">Some checks failed. Re-recording will give a noticeably better twin. You can still upload if you understand the trade-off.</Alert>}
                <div className="flex gap-2">
                  <Button variant={level === "fail" ? "secondary" : "primary"} loading={busy === "video"} onClick={uploadVideo}>
                    {level === "fail" ? "Upload anyway" : "Save training video"}
                  </Button>
                  <Button variant="ghost" onClick={() => { setPending(null); setValidation(null); }}>Discard</Button>
                </div>
              </div>
            )}
          </details>
        </Step>

        <Step n={3} title="Analyze face & gestures" done={analyzed} active={hasVideo && !analyzed}>
          {!hasVideo ? <p className="text-sm text-ink-500">Add a training video first.</p> : (
            <div className="space-y-3">
              {analysis && (
                <p className="text-sm text-ink-300">
                  Face visible <b className="readout">{analysis.face_visible_pct}%</b> · blinks <b className="readout">{analysis.blink_rate_per_min}/min</b> ·
                  {" "}<b className="readout">{analysis.best_segments.length}</b> frontal segments.{" "}
                  <Link href={`/analysis?avatar=${avatar.id}`} className="text-amber">Open full report →</Link>
                </p>
              )}
              <AnalysisRunner avatarId={avatar.id} sessionId={session?.id} videoPath={avatar.training_video_path!} localFile={localVideo}
                onSaved={(r) => { setAnalysis(r.summary); reload(); }} />
            </div>
          )}
        </Step>

        <Step n={4} title="Create digital twin" done={avatar.status === "ready"} active={analyzed && avatar.status !== "ready"}>
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Lip-sync engine" hint={avatar.provider === "latentsync" ? "LatentSync 1.5 — best quality, ~8 GB VRAM (fits a free Kaggle T4)" : "MuseTalk 1.5 — faster, slightly softer mouth"}>
                <Select value={avatar.provider} disabled={avatar.status === "preparing"}
                  onChange={async (e) => { await sb.from("avatar_profiles").update({ provider: e.target.value }).eq("id", avatar.id); reload(); }}>
                  <option value="latentsync">LatentSync (open source)</option>
                  <option value="musetalk">MuseTalk (open source)</option>
                </Select>
              </Field>
            </div>
            {avatar.status === "ready" && avatar.base_video_path && (
              <div className="grid gap-4 md:grid-cols-2">
                <StoredVideo bucket="generated" path={avatar.base_video_path} className="aspect-video w-full" />
                <Alert tone="ok" title="Digital twin ready">Your base clip is prepared. You never need to repeat onboarding — go to <Link href="/generate" className="text-amber">Script to Video</Link>.</Alert>
              </div>
            )}
            {jobId ? (
              <JobProgress jobId={jobId} onDone={() => { reload(); }} />
            ) : (
              <Button variant="primary" onClick={prepare} loading={busy === "prepare"} disabled={!hasVideo && !avatar.photo_path}>
                <Sparkles className="size-4" /> {avatar.status === "ready" ? "Rebuild digital twin" : "Create digital twin"}
              </Button>
            )}
            {!hasVideo && avatar.photo_path && (
              <p className="text-xs text-ink-500"><ScanFace className="mr-1 inline size-3" />Photo-only mode: the GPU worker animates the mouth on your still photo. Head and eyes stay still, so a training video looks far more natural.</p>
            )}
          </div>
        </Step>
      </div>
    </Card>
  );
}
