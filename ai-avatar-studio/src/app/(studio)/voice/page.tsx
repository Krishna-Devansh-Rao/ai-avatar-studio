"use client";
import { useCallback, useEffect, useState } from "react";
import { Mic, Trash, RefreshCw, Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { removeFiles, uploadUserFile } from "@/lib/storage";
import { analyzeAudio, overall, type AudioQuality } from "@/lib/media/audio";
import type { VoiceProfile, Lang } from "@/lib/types";
import { Alert, Badge, Button, Card, Empty, Field, Input, PageHeader, Segmented, Select, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { FileDrop } from "@/components/studio/FileDrop";
import { Recorder } from "@/components/studio/Recorder";
import { ChecksList } from "@/components/studio/Checks";
import { StoredAudio } from "@/components/studio/Media";
import { JobProgress } from "@/components/studio/JobProgress";

const READ_ALOUD: Record<Lang, string> = {
  en: "Hi, I'm recording this sample so my digital twin sounds exactly like me. I speak at my normal pace, with natural pauses. Today I want to share a few ideas about learning, building things, and staying curious every single day.",
  hi: "नमस्ते, मैं यह सैंपल इसलिए रिकॉर्ड कर रहा हूँ ताकि मेरा डिजिटल ट्विन बिल्कुल मेरी तरह बोले। मैं अपनी सामान्य गति से, स्वाभाविक रुकावटों के साथ बोल रहा हूँ। आज मैं सीखने और रोज़ कुछ नया बनाने के बारे में बात करूँगा।",
  hinglish: "Hello dosto, main yeh sample record kar raha hoon taaki mera digital twin bilkul meri tarah bole. Main normal speed mein, natural pauses ke saath bol raha hoon. Aaj hum baat karenge learning aur daily kuch naya build karne ke baare mein.",
};

export default function VoicePage() {
  const sb = supabaseBrowser();
  const [voices, setVoices] = useState<VoiceProfile[] | null>(null);
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb.from("voice_profiles").select("*").order("created_at", { ascending: false });
    setVoices((data ?? []) as VoiceProfile[]);
    const { data: js } = await sb.from("generation_jobs").select("id,payload,status").eq("type", "voice_verify").in("status", ["queued", "running", "failed"]);
    const map: Record<string, string> = {};
    (js ?? []).forEach((j) => { const vid = (j.payload as { voice_id?: string }).voice_id; if (vid && !map[vid]) map[vid] = j.id; });
    setJobs(map);
  }, [sb]);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <PageHeader kicker="Voice cloning" title="Voice Studio"
        description="Record or upload a clean voice sample. The GPU worker clones it with Chatterbox (MIT) or IndicF5 (Hindi) and generates a preview. A profile is only marked ready after the worker succeeds."
        action={!creating && <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" /> New voice profile</Button>} />
      {creating && <NewVoice onCancel={() => setCreating(false)} onCreated={(vid, jid) => { setCreating(false); setJobs((j) => ({ ...j, [vid]: jid })); load(); }} />}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {voices === null ? <Spinner label="Loading" /> : voices.length === 0 && !creating ? (
          <div className="md:col-span-2"><Empty icon={<Mic className="size-6" />} title="No voice profiles">Create one to clone your voice.</Empty></div>
        ) : voices.map((v) => <VoiceCard key={v.id} voice={v} jobId={jobs[v.id]} reload={load} onJob={(jid) => setJobs((j) => ({ ...j, [v.id]: jid }))} />)}
      </div>
    </>
  );
}

function NewVoice({ onCancel, onCreated }: { onCancel: () => void; onCreated: (voiceId: string, jobId: string) => void }) {
  const [name, setName] = useState("My voice");
  const [language, setLanguage] = useState<Lang>("en");
  const [provider, setProvider] = useState<"chatterbox" | "indicf5" | "elevenlabs">("chatterbox");
  const [mode, setMode] = useState<"record" | "upload">("record");
  const [file, setFile] = useState<File | null>(null);
  const [quality, setQuality] = useState<AudioQuality | null>(null);
  const [transcript, setTranscript] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function take(f: File) {
    setFile(f); setQuality(null); setErr(null);
    try { setQuality(await analyzeAudio(f, { minSec: 6, maxSec: 300, idealMin: 15 })); }
    catch (e) { setErr((e as Error).message); }
  }

  async function save() {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const sb = supabaseBrowser();
      const path = await uploadUserFile("uploads", "voices", file, "audio");
      const { data: auth } = await sb.auth.getUser();
      const { data, error } = await sb.from("voice_profiles").insert({
        user_id: auth.user!.id, name, language, provider, sample_path: path,
        sample_transcript: transcript.trim() || null, consent_confirmed: consent,
        quality: quality ? { ...quality, checks: quality.checks } : {},
      }).select("id").single();
      if (error) throw new Error(error.message);
      const r = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "voice_verify", voice_id: data.id }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      onCreated(data.id, j.job_id);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const level = quality ? overall(quality.checks) : null;
  return (
    <Card title="New voice profile" className="mb-2">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Language">
              <Select value={language} onChange={(e) => { const l = e.target.value as Lang; setLanguage(l); if (l === "en" && provider === "indicf5") setProvider("chatterbox"); }}>
                <option value="en">English</option><option value="hi">Hindi</option><option value="hinglish">Hinglish</option>
              </Select>
            </Field>
          </div>
          <Field label="Cloning engine" hint={
            provider === "chatterbox" ? "Chatterbox Multilingual V3 · MIT licence · English + Hindi, zero-shot from ~10 s"
            : provider === "indicf5" ? "IndicF5 (AI4Bharat) · Hindi + 10 Indian languages · needs the exact transcript of your sample"
            : "Paid API. Needs ELEVENLABS_API_KEY set on the GPU worker, otherwise verification fails with a clear error."}>
            <Select value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}>
              <option value="chatterbox">Chatterbox (free, open source)</option>
              <option value="indicf5" disabled={language === "en"}>IndicF5 (free, Hindi)</option>
              <option value="elevenlabs">ElevenLabs (paid, optional)</option>
            </Select>
          </Field>
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-3.5 text-xs leading-relaxed text-ink-400">
            <p className="mb-1.5 font-medium text-ink-200">How to record a great sample</p>
            <ul className="list-disc space-y-0.5 pl-4">
              <li>15–30 seconds of continuous, natural speech in the target language.</li>
              <li>Quiet, soft-furnished room (no fan, AC or echo). Phone mic 15–20 cm from your mouth.</li>
              <li>Speak in the tone you want your videos to have. Don&apos;t whisper or shout.</li>
              <li>No music, no other voices, no background TV.</li>
            </ul>
            <p className="mt-2 text-ink-300">Read this aloud:</p>
            <p className="mt-1 italic text-ink-200">&ldquo;{READ_ALOUD[language]}&rdquo;</p>
            <button className="mt-1 text-amber" onClick={() => setTranscript(READ_ALOUD[language])}>Use as transcript</button>
          </div>
        </div>
        <div className="space-y-4">
          <Segmented value={mode} onChange={setMode} options={[{ value: "record", label: "Record" }, { value: "upload", label: "Upload" }]} />
          {mode === "record" ? <Recorder kind="audio" maxSeconds={90} onRecorded={take} /> : <FileDrop kind="audio" onFile={take} label="Drop a voice sample" />}
          {file && <audio controls src={URL.createObjectURL(file)} className="w-full" />}
          {quality && (
            <>
              <div className="flex items-center gap-2"><span className="label-caps">Sample quality</span><Badge tone={level === "pass" ? "ok" : level === "warn" ? "warn" : "bad"}>{level}</Badge></div>
              <ChecksList checks={quality.checks} />
            </>
          )}
          <Field label={`Transcript of the sample${provider === "indicf5" ? " (required)" : " (optional)"}`}>
            <Textarea rows={3} value={transcript} onChange={(e) => setTranscript(e.target.value)} />
          </Field>
          <label className="flex gap-2 text-xs text-ink-300">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            This is my own voice, or I have the speaker&apos;s explicit, legal permission to clone it.
          </label>
          {err && <Alert tone="bad">{err}</Alert>}
          <div className="flex gap-2">
            <Button variant="primary" loading={busy} onClick={save}
              disabled={!file || !consent || !name.trim() || level === "fail" || (provider === "indicf5" && !transcript.trim())}>
              Save & clone voice
            </Button>
            <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          </div>
          {level === "fail" && <p className="text-xs text-tally">Fix the failed checks and record again. A noisy sample produces a noisy clone.</p>}
        </div>
      </div>
    </Card>
  );
}

function VoiceCard({ voice, jobId, reload, onJob }: { voice: VoiceProfile; jobId?: string; reload: () => void; onJob: (id: string) => void }) {
  const sb = supabaseBrowser();
  const [s, setS] = useState(voice.settings);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function saveSettings() {
    setSaving(true);
    const { error } = await sb.from("voice_profiles").update({ settings: s }).eq("id", voice.id);
    setSaving(false);
    if (error) setErr(error.message);
  }
  async function reverify() {
    setErr(null);
    const r = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "voice_verify", voice_id: voice.id }) });
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    onJob(j.job_id);
  }
  async function del() {
    if (!confirm(`Delete voice "${voice.name}" and its audio files?`)) return;
    try {
      await removeFiles("uploads", [voice.sample_path]);
      await removeFiles("generated", [voice.preview_path, voice.provider === "chatterbox" || voice.provider === "indicf5" ? voice.provider_voice_id : null]);
      const { error } = await sb.from("voice_profiles").delete().eq("id", voice.id);
      if (error) throw new Error(error.message);
      reload();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <Card title={<span className="flex items-center gap-2">{voice.name} <StatusBadge status={voice.status} /></span>}
      subtitle={`${voice.provider} · ${voice.language}`}
      action={<div className="flex"><Button variant="ghost" onClick={reverify} title="Re-run verification"><RefreshCw className="size-4" /></Button><Button variant="ghost" onClick={del}><Trash className="size-4" /></Button></div>}>
      <div className="space-y-4">
        <div><p className="label-caps mb-1.5">Original sample</p><StoredAudio bucket="uploads" path={voice.sample_path} /></div>
        {voice.preview_path && <div><p className="label-caps mb-1.5">Cloned preview</p><StoredAudio bucket="generated" path={voice.preview_path} /></div>}
        {voice.status === "failed" && voice.error && <Alert tone="bad" title="Verification failed">{voice.error}</Alert>}
        {jobId && voice.status !== "ready" && <JobProgress jobId={jobId} compact onDone={reload} />}
        <div className="grid grid-cols-3 gap-3">
          {([["speed", "Speed", 0.7, 1.4], ["exaggeration", "Expressiveness", 0.25, 1.0], ["cfg_weight", "Pacing control", 0, 1]] as const).map(([k, label, min, max]) => (
            <Field key={k} label={label} hint={<span className="readout">{s[k].toFixed(2)}</span>}>
              <input type="range" min={min} max={max} step={0.05} value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} className="w-full" />
            </Field>
          ))}
        </div>
        <p className="text-xs text-ink-500">Expressiveness ≈ style (higher = more animated, less stable). Pacing control ≈ stability (lower = slower, more deliberate). Speed is applied after synthesis without changing pitch.</p>
        <Button onClick={saveSettings} loading={saving}>Save voice settings</Button>
        {err && <Alert tone="bad">{err}</Alert>}
      </div>
    </Card>
  );
}
