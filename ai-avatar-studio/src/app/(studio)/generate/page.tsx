"use client";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Clapperboard, Download, Save, Monitor, Smartphone, Square as SquareIcon, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { uploadUserFile, signedUrl } from "@/lib/storage";
import { estimateDuration, validateScript, wordCount, MAX_SCRIPT_CHARS } from "@/lib/script";
import {
  DEFAULT_SETTINGS, type AvatarProfile, type Background, type VideoSettings, type VoiceProfile, type Lang,
  type SpeakingStyle, type Emotion, type Aspect, type VideoGeneration, type GenerationJob,
} from "@/lib/types";
import { Alert, Button, Card, Field, Input, PageHeader, Segmented, Select, Spinner, Textarea, Toggle } from "@/components/ui";
import { BackgroundView } from "@/components/studio/BackgroundTile";
import { StoredImage, StoredVideo } from "@/components/studio/Media";
import { JobProgress } from "@/components/studio/JobProgress";
import { BrollPanel } from "@/components/studio/BrollPanel";
import { FileDrop } from "@/components/studio/FileDrop";
import { cn, fmtDuration } from "@/lib/format";

const STYLES: SpeakingStyle[] = ["professional", "friendly", "energetic", "educational", "storytelling", "casual", "serious", "conversational"];
const EMOTIONS: Emotion[] = ["neutral", "happy", "excited", "serious", "curious", "confident"];

function AssetSlot({ label, path, kind, onChange }: { label: string; path: string | null; kind: "audio" | "video" | "image"; onChange: (p: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <p className="label-caps mb-1.5">{label}</p>
      {path ? (
        <div className="flex items-center justify-between rounded-lg border border-ink-700 px-3 py-2 text-xs">
          <span className="truncate text-ink-300">{path.split("/").pop()}</span>
          <button onClick={() => onChange(null)} className="text-ink-500 hover:text-tally"><X className="size-3.5" /></button>
        </div>
      ) : (
        <FileDrop kind={kind} label={`Upload ${label.toLowerCase()}`} disabled={busy} onFile={async (f) => {
          setBusy(true); setErr(null);
          try { onChange(await uploadUserFile("uploads", "assets", f, kind)); } catch (e) { setErr((e as Error).message); }
          setBusy(false);
        }} />
      )}
      {busy && <Spinner label="Uploading" />}
      {err && <p className="mt-1 text-xs text-tally">{err}</p>}
    </div>
  );
}

function GenerateInner() {
  const sb = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const [projectId, setProjectId] = useState<string | null>(params.get("project"));
  const [title, setTitle] = useState("Untitled video");
  const [script, setScript] = useState("");
  const [avatarId, setAvatarId] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [backgroundId, setBackgroundId] = useState<string | null>(null);
  const [s, setS] = useState<VideoSettings>(DEFAULT_SETTINGS);
  const [avatars, setAvatars] = useState<AvatarProfile[] | null>(null);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [backgrounds, setBackgrounds] = useState<Background[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [generation, setGeneration] = useState<VideoGeneration | null>(null);
  const [busy, setBusy] = useState<"save" | "generate" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([
      sb.from("avatar_profiles").select("*").order("created_at", { ascending: false }),
      sb.from("voice_profiles").select("*").order("created_at", { ascending: false }),
      sb.from("backgrounds").select("*").order("created_at", { ascending: false }),
    ]).then(([a, v, b]) => {
      const av = (a.data ?? []) as AvatarProfile[];
      const vo = (v.data ?? []) as VoiceProfile[];
      setAvatars(av); setVoices(vo); setBackgrounds((b.data ?? []) as Background[]);
      setAvatarId((x) => x || av.find((i) => i.status === "ready")?.id || "");
      const firstVoice = vo.find((i) => i.status === "ready");
      setVoiceId((x) => {
        // New project: start in the language of the default voice.
        if (!x && firstVoice && !params.get("project")) setS((cur) => ({ ...cur, language: firstVoice.language }));
        return x || firstVoice?.id || "";
      });
    });
  }, [sb, params]);

  // Load an existing project
  useEffect(() => {
    const pid = params.get("project");
    if (!pid) return;
    (async () => {
      const { data: p } = await sb.from("video_projects").select("*, scripts(body,title)").eq("id", pid).maybeSingle();
      if (!p) return setErr("Project not found.");
      setProjectId(p.id);
      setTitle(p.title);
      setScript((p.scripts as { body: string } | null)?.body ?? "");
      if (p.avatar_id) setAvatarId(p.avatar_id);
      if (p.voice_id) setVoiceId(p.voice_id);
      setBackgroundId(p.background_id);
      setS({ ...DEFAULT_SETTINGS, ...(p.settings as Partial<VideoSettings>), subtitles: { ...DEFAULT_SETTINGS.subtitles, ...((p.settings as VideoSettings).subtitles ?? {}) } });
      const { data: j } = await sb.from("generation_jobs").select("id,status").eq("project_id", pid).eq("type", "video").order("created_at", { ascending: false }).limit(1);
      if (j?.[0] && ["queued", "running", "failed"].includes(j[0].status)) setJobId(j[0].id);
    })();
  }, [params, sb]);

  const voice = voices.find((v) => v.id === voiceId);
  const avatar = avatars?.find((a) => a.id === avatarId);
  const bg = backgrounds.find((b) => b.id === backgroundId) ?? null;
  const est = estimateDuration(script, s.language, s.speed);
  const issues = useMemo(() => (script ? validateScript(script, s.language) : []), [script, s.language]);
  const up = <K extends keyof VideoSettings>(k: K, v: VideoSettings[K]) => { setS((x) => ({ ...x, [k]: v })); setSaved(false); };
  const sub = <K extends keyof VideoSettings["subtitles"]>(k: K, v: VideoSettings["subtitles"][K]) => setS((x) => ({ ...x, subtitles: { ...x.subtitles, [k]: v } }));

  const body = (draft: boolean) => JSON.stringify({ project_id: projectId, title, script, avatar_id: avatarId, voice_id: voiceId, background_id: backgroundId, settings: s, draft_only: draft });

  async function save() {
    setBusy("save"); setErr(null);
    const r = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: body(true) });
    const j = await r.json();
    setBusy(null);
    if (!r.ok) return setErr(j.error);
    setProjectId(j.project_id); setSaved(true);
    router.replace(`/generate?project=${j.project_id}`);
  }

  async function generate() {
    setBusy("generate"); setErr(null); setGeneration(null);
    const r = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: body(false) });
    const j = await r.json();
    setBusy(null);
    if (!r.ok) return setErr(j.error);
    setProjectId(j.project_id);
    setJobId(j.job_id);
    router.replace(`/generate?project=${j.project_id}`);
  }

  const onDone = useCallback(async (job: GenerationJob) => {
    const { data } = await sb.from("video_generations").select("*").eq("job_id", job.id).maybeSingle();
    setGeneration(data as VideoGeneration);
  }, [sb]);

  async function download() {
    if (!generation?.output_path) return;
    const url = await signedUrl("generated", generation.output_path, 600);
    const a = document.createElement("a");
    a.href = `${url}&download=${encodeURIComponent(title.replace(/[^\w\- ]+/g, "") || "video")}.mp4`;
    a.click();
  }

  if (avatars === null) return <Spinner label="Loading studio" />;
  const readyAvatars = avatars.filter((a) => a.status === "ready");
  const readyVoices = voices.filter((v) => v.status === "ready");
  const frame = s.aspect === "9:16" ? "aspect-[9/16] w-full max-w-[300px]" : s.aspect === "1:1" ? "aspect-square w-full max-w-[380px]" : "aspect-video w-full";
  const subStyle = s.subtitles.position === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[12%]";
  const logoPos = { "top-left": "left-3 top-3", "top-right": "right-3 top-3", "bottom-left": "left-3 bottom-3", "bottom-right": "right-3 bottom-3" }[s.logo_position];
  const canGenerate = avatar?.status === "ready" && voice?.status === "ready" && script.trim() && issues.length === 0;

  return (
    <>
      <PageHeader kicker="Production" title="Script to Video"
        description="Type a script, pick your twin and voice, set the scene. The worker renders a real MP4 — every stage below reports actual provider status." />

      {(readyAvatars.length === 0 || readyVoices.length === 0) && (
        <div className="mb-6"><Alert tone="warn" title="Finish onboarding first">
          {readyAvatars.length === 0 && <>No ready avatar — <Link href="/avatar" className="text-amber">create your digital twin</Link>. </>}
          {readyVoices.length === 0 && <>No verified voice — <Link href="/voice" className="text-amber">clone your voice</Link>.</>}
        </Alert></div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_400px]">
        <div className="space-y-6">
          <Card title="Script">
            <div className="space-y-4">
              <Field label="Script title"><Input value={title} onChange={(e) => { setTitle(e.target.value); setSaved(false); }} maxLength={140} /></Field>
              <Field label="Script" hint={
                <span className="readout flex flex-wrap gap-x-4">
                  <span>{wordCount(script)} words</span><span>{script.length}/{MAX_SCRIPT_CHARS} chars</span><span>≈ {fmtDuration(est)} spoken</span>
                </span>}>
                <Textarea rows={10} value={script} maxLength={MAX_SCRIPT_CHARS} onChange={(e) => { setScript(e.target.value); setSaved(false); }}
                  placeholder={s.language === "hi" ? "यहाँ अपनी स्क्रिप्ट लिखें…" : s.language === "hinglish" ? "Namaste dosto! Aaj hum baat karenge…" : "Hey everyone! Today I want to show you…"}
                  className="font-[450] text-[15px]" />
              </Field>
              {issues.length > 0 && <Alert tone="warn">{issues.map((i) => <p key={i}>{i}</p>)}</Alert>}
            </div>
          </Card>

          <Card title="Twin & voice">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Avatar">
                <Select value={avatarId} onChange={(e) => setAvatarId(e.target.value)}>
                  <option value="">Select…</option>
                  {avatars.map((a) => <option key={a.id} value={a.id} disabled={a.status !== "ready"}>{a.name}{a.status !== "ready" ? ` (${a.status})` : ""}</option>)}
                </Select>
              </Field>
              <Field label="Voice profile">
                <Select value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                  <option value="">Select…</option>
                  {voices.map((v) => <option key={v.id} value={v.id} disabled={v.status !== "ready"}>{v.name} · {v.provider}{v.status !== "ready" ? ` (${v.status})` : ""}</option>)}
                </Select>
              </Field>
              <Field label="Language">
                <Select value={s.language} onChange={(e) => up("language", e.target.value as Lang)}>
                  <option value="en">English</option><option value="hi">Hindi (देवनागरी)</option><option value="hinglish">Hinglish (Roman)</option>
                </Select>
              </Field>
              <Field label="Speaking style">
                <Select value={s.style} onChange={(e) => up("style", e.target.value as SpeakingStyle)}>
                  {STYLES.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}
                </Select>
              </Field>
              <Field label="Emotion">
                <Select value={s.emotion} onChange={(e) => up("emotion", e.target.value as Emotion)}>
                  {EMOTIONS.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}
                </Select>
              </Field>
              <Field label="Speaking speed" hint={<span className="readout">{s.speed.toFixed(2)}×</span>}>
                <input type="range" min={0.7} max={1.4} step={0.05} value={s.speed} onChange={(e) => up("speed", Number(e.target.value))} className="mt-2 w-full" />
              </Field>
            </div>
            {voice && s.language !== voice.language && (
              <p className="mt-3 text-xs text-amber">Your voice sample is {voice.language} but the script is {s.language}. Cross-language cloning works but may carry an accent.</p>
            )}
            {s.language === "hinglish" && <p className="mt-2 text-xs text-ink-500">Hinglish is synthesized with the Hindi model. For the most natural result, write Hindi words in Devanagari and English words in Latin script.</p>}
          </Card>

          <Card title="Scene">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-4">
                <Field label="Aspect ratio">
                  <Segmented value={s.aspect} onChange={(v) => up("aspect", v as Aspect)} options={[
                    { value: "9:16", label: <span className="flex items-center gap-1.5"><Smartphone className="size-3.5" />9:16</span> },
                    { value: "16:9", label: <span className="flex items-center gap-1.5"><Monitor className="size-3.5" />16:9</span> },
                    { value: "1:1", label: <span className="flex items-center gap-1.5"><SquareIcon className="size-3.5" />1:1</span> }]} />
                </Field>
                <Field label="Resolution">
                  <Segmented value={String(s.resolution) as "720" | "1080"} onChange={(v) => up("resolution", Number(v) as 720 | 1080)} options={[{ value: "720", label: "720p" }, { value: "1080", label: "1080p" }]} />
                </Field>
                <Field label="Keying method">
                  <Segmented value={s.keying} onChange={(v) => up("keying", v)} options={[{ value: "segmentation", label: "AI segmentation" }, { value: "chroma", label: "Green screen key" }]} />
                </Field>
                {s.keying === "chroma" && <Field label="Key colour"><input type="color" value={s.chroma_color} onChange={(e) => up("chroma_color", e.target.value.toUpperCase())} className="h-9 w-14 rounded border border-ink-600 bg-ink-900" /></Field>}
              </div>
              <div>
                <p className="label-caps mb-2">Background</p>
                <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
                  <button onClick={() => setBackgroundId(null)} className={cn("overflow-hidden rounded-lg border", !backgroundId ? "border-amber" : "border-ink-700")}>
                    <BackgroundView bg={null} className="aspect-video" />
                  </button>
                  {backgrounds.map((b) => (
                    <button key={b.id} onClick={() => setBackgroundId(b.id)} title={b.name} className={cn("overflow-hidden rounded-lg border", backgroundId === b.id ? "border-amber" : "border-ink-700")}>
                      <BackgroundView bg={b} className="aspect-video" />
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-ink-500">Manage backgrounds in <Link href="/backgrounds" className="text-amber">Background Studio</Link>.</p>
              </div>
            </div>
          </Card>

          <Card title="Subtitles">
            <div className="space-y-4">
              <Toggle checked={s.subtitles.enabled} onChange={(v) => sub("enabled", v)} label="Burn in subtitles (word timings from Whisper)" />
              {s.subtitles.enabled && (
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label="Style">
                    <Select value={s.subtitles.style} onChange={(e) => sub("style", e.target.value as "clean" | "bold" | "highlight")}>
                      <option value="clean">Clean</option><option value="bold">Bold box</option><option value="highlight">Word highlight</option>
                    </Select>
                  </Field>
                  <Field label="Position">
                    <Select value={s.subtitles.position} onChange={(e) => sub("position", e.target.value as "bottom" | "middle")}>
                      <option value="bottom">Bottom</option><option value="middle">Middle</option>
                    </Select>
                  </Field>
                  <Field label="Words per caption"><Input type="number" min={1} max={12} value={s.subtitles.max_words} onChange={(e) => sub("max_words", Number(e.target.value))} /></Field>
                  <Field label="Font size" hint={<span className="readout">{s.subtitles.font_size}px @1080p</span>}>
                    <input type="range" min={28} max={110} value={s.subtitles.font_size} onChange={(e) => sub("font_size", Number(e.target.value))} className="mt-2 w-full" />
                  </Field>
                  <Field label="Text colour"><input type="color" value={s.subtitles.color} onChange={(e) => sub("color", e.target.value.toUpperCase())} className="h-9 w-full rounded border border-ink-600 bg-ink-900" /></Field>
                  <Field label="Highlight colour"><input type="color" value={s.subtitles.highlight_color} onChange={(e) => sub("highlight_color", e.target.value.toUpperCase())} className="h-9 w-full rounded border border-ink-600 bg-ink-900" /></Field>
                </div>
              )}
            </div>
          </Card>

          <Card title="Audio, branding & extras">
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-3">
                <Field label="Voice volume" hint={<span className="readout">{Math.round(s.voice_volume * 100)}%</span>}>
                  <input type="range" min={0} max={2} step={0.05} value={s.voice_volume} onChange={(e) => up("voice_volume", Number(e.target.value))} className="w-full" />
                </Field>
                <AssetSlot label="Background music" kind="audio" path={s.music_path} onChange={(p) => up("music_path", p)} />
                {s.music_path && (
                  <Field label="Music volume" hint={<span className="readout">{Math.round(s.music_volume * 100)}%</span>}>
                    <input type="range" min={0} max={1} step={0.01} value={s.music_volume} onChange={(e) => up("music_volume", Number(e.target.value))} className="w-full" />
                  </Field>
                )}
              </div>
              <div className="space-y-3">
                <AssetSlot label="Logo overlay" kind="image" path={s.logo_path} onChange={(p) => up("logo_path", p)} />
                {s.logo_path && (
                  <Field label="Logo position">
                    <Select value={s.logo_position} onChange={(e) => up("logo_position", e.target.value as VideoSettings["logo_position"])}>
                      <option value="top-left">Top left</option><option value="top-right">Top right</option>
                      <option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option>
                    </Select>
                  </Field>
                )}
                <Field label="Watermark text"><Input value={s.watermark_text} maxLength={60} placeholder="@yourhandle" onChange={(e) => up("watermark_text", e.target.value)} /></Field>
                {s.watermark_text && (
                  <Field label="Watermark opacity" hint={<span className="readout">{Math.round(s.watermark_opacity * 100)}%</span>}>
                    <input type="range" min={0.1} max={1} step={0.05} value={s.watermark_opacity} onChange={(e) => up("watermark_opacity", Number(e.target.value))} className="w-full" />
                  </Field>
                )}
              </div>
              <AssetSlot label="Intro clip" kind="video" path={s.intro_path} onChange={(p) => up("intro_path", p)} />
              <AssetSlot label="Outro clip" kind="video" path={s.outro_path} onChange={(p) => up("outro_path", p)} />
            </div>
          </Card>

          <Card title="B-roll" subtitle="Optional cutaways. Nothing is inserted unless you place it.">
            {projectId ? <BrollPanel projectId={projectId} script={script} lang={s.language} estimatedSec={Math.max(est, 5)} />
              : <p className="text-sm text-ink-400">Save the draft first to start placing B-roll.</p>}
          </Card>
        </div>

        <div className="space-y-6 xl:sticky xl:top-8 xl:self-start">
          <Card title="Preview" subtitle="Layout preview — the real render comes from the GPU worker.">
            <BackgroundView bg={bg} className={cn("mx-auto rounded-xl border border-ink-700", frame)}>
              <div className="absolute inset-x-[20%] bottom-0 top-[24%] overflow-hidden rounded-t-[45%]">
                {avatar?.photo_path ? <StoredImage bucket="uploads" path={avatar.photo_path} className="size-full rounded-none" /> : <div className="size-full bg-ink-950/70" />}
              </div>
              {s.subtitles.enabled && (
                <div className={cn("absolute inset-x-3 text-center font-extrabold leading-tight", subStyle)}
                  style={{ fontSize: `${Math.max(10, s.subtitles.font_size / (s.aspect === "16:9" ? 5 : 4))}px`, color: s.subtitles.color, textShadow: "0 2px 6px rgba(0,0,0,.8)" }}>
                  <span className={cn(s.subtitles.style === "bold" && "rounded bg-black/70 px-1.5 py-0.5")}>
                    {(script.trim() || "Your subtitles appear here").split(/\s+/).slice(0, s.subtitles.max_words).map((w, i) => (
                      <span key={i} style={i === 0 && s.subtitles.style === "highlight" ? { color: s.subtitles.highlight_color } : undefined}>{w} </span>
                    ))}
                  </span>
                </div>
              )}
              {s.logo_path && <div className={cn("absolute size-8 overflow-hidden rounded", logoPos)}><StoredImage bucket="uploads" path={s.logo_path} className="size-8 object-contain" /></div>}
              {s.watermark_text && <div className="absolute bottom-2 right-2 readout text-[10px]" style={{ opacity: s.watermark_opacity }}>{s.watermark_text}</div>}
            </BackgroundView>
            <div className="readout mt-3 flex justify-between text-xs text-ink-400">
              <span>{s.aspect} · {s.resolution}p</span><span>≈ {fmtDuration(est)}</span>
            </div>
          </Card>

          <Card>
            <div className="space-y-3">
              {err && <Alert tone="bad">{err}</Alert>}
              <div className="flex gap-2">
                <Button onClick={save} loading={busy === "save"} disabled={!avatarId || !voiceId || !script.trim()}><Save className="size-4" /> {saved ? "Saved" : "Save draft"}</Button>
                <Button variant="primary" className="flex-1" onClick={generate} loading={busy === "generate"} disabled={!canGenerate}>
                  <Clapperboard className="size-4" /> Generate video
                </Button>
              </div>
              {!canGenerate && <p className="text-xs text-ink-500">Needs a ready avatar, a verified voice and a valid script.</p>}
            </div>
          </Card>

          {jobId && (
            <Card title="Generation">
              <JobProgress key={jobId} jobId={jobId} onDone={onDone} />
            </Card>
          )}
          {generation?.output_path && (
            <Card title="Final video">
              <StoredVideo bucket="generated" path={generation.output_path} className="w-full" />
              <div className="mt-3 flex items-center justify-between">
                <span className="readout text-xs text-ink-400">{generation.width}×{generation.height} · {fmtDuration(generation.duration_sec)}</span>
                <Button variant="primary" onClick={download}><Download className="size-4" /> Download MP4</Button>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

export default function GeneratePage() {
  return <Suspense><GenerateInner /></Suspense>;
}
