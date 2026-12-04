"use client";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert, Badge, Button, Card, PageHeader, Spinner } from "@/components/ui";
import { fmtDate } from "@/lib/format";

interface Worker { worker_id: string; last_seen: string; online: boolean; info: { gpu?: string; vram_gb?: number; engines?: Record<string, { ok: boolean; detail?: string }>; version?: string } }
interface Status {
  database: { ok: boolean; latency_ms: number; error?: string };
  storage: { ok: boolean; error?: string };
  pexels: { configured: boolean; ok?: boolean; error?: string };
  workers: Worker[];
}

function Row({ name, desc, state, detail }: { name: string; desc: string; state: "ok" | "missing" | "error" | "offline"; detail?: string }) {
  const tone = state === "ok" ? "ok" : state === "missing" ? "warn" : "bad";
  const label = { ok: "connected", missing: "not configured", error: "error", offline: "offline" }[state];
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="font-medium">{name}</p>
        <p className="text-xs text-ink-400">{desc}</p>
        {detail && <p className="readout mt-1 break-words text-xs text-ink-500">{detail}</p>}
      </div>
      <Badge tone={tone}>{label}</Badge>
    </div>
  );
}

export default function ApiSettings() {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/status");
    const j = await r.json();
    setLoading(false);
    if (!r.ok) return setErr(j.error);
    setS(j); setErr(null);
  }, []);
  useEffect(() => { load(); }, [load]);

  const w = s?.workers.find((x) => x.online);
  const eng = (k: string) => w?.info.engines?.[k];
  const engineRow = (key: string, name: string, desc: string) => {
    const e = eng(key);
    return <Row key={key} name={name} desc={desc} state={!w ? "offline" : e?.ok ? "ok" : e ? "error" : "missing"} detail={e?.detail} />;
  };

  return (
    <>
      <PageHeader kicker="Integrations" title="API Settings"
        description="Live connection status. API keys never reach the browser: Supabase/Pexels keys live in the server environment, model weights and optional paid keys live on your GPU worker."
        action={<Button onClick={load} loading={loading}><RefreshCw className="size-4" /> Recheck</Button>} />
      {err && <Alert tone="bad">{err}</Alert>}
      {!s ? <Spinner label="Checking connections" /> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Platform">
            <div className="divide-y divide-ink-700">
              <Row name="Supabase database" desc="Postgres + Row Level Security" state={s.database.ok ? "ok" : "error"} detail={s.database.ok ? `${s.database.latency_ms} ms` : s.database.error} />
              <Row name="Supabase storage" desc="Private buckets: uploads, backgrounds, generated" state={s.storage.ok ? "ok" : "error"} detail={s.storage.error} />
              <Row name="Pexels API" desc="Stock backgrounds and B-roll (free key)" state={!s.pexels.configured ? "missing" : s.pexels.ok ? "ok" : "error"}
                detail={!s.pexels.configured ? "Set PEXELS_API_KEY in .env.local and restart." : s.pexels.error} />
            </div>
          </Card>
          <Card title="GPU worker" subtitle="Runs voice cloning, lip-sync, segmentation, Whisper and FFmpeg.">
            {s.workers.length === 0 ? (
              <Alert tone="warn" title="No worker has ever connected">Start the worker (see below). Jobs wait safely in the queue until one is online.</Alert>
            ) : (
              <ul className="space-y-2 text-sm">
                {s.workers.map((x) => (
                  <li key={x.worker_id} className="flex items-center justify-between gap-3">
                    <span className="readout">{x.worker_id}</span>
                    <span className="flex items-center gap-2 text-xs text-ink-400">{x.info.gpu ?? "?"}{x.info.vram_gb ? ` · ${x.info.vram_gb} GB` : ""} · {fmtDate(x.last_seen)}
                      <Badge tone={x.online ? "ok" : "neutral"}>{x.online ? "online" : "offline"}</Badge></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="AI engines (reported by the online worker)">
            <div className="divide-y divide-ink-700">
              {engineRow("chatterbox", "Chatterbox Multilingual", "Voice cloning, English + Hindi · MIT")}
              {engineRow("indicf5", "IndicF5", "Hindi / Indian-language voice cloning · AI4Bharat")}
              {engineRow("latentsync", "LatentSync 1.5", "Lip-sync on your training footage · ByteDance, Apache-2.0")}
              {engineRow("musetalk", "MuseTalk 1.5", "Fast lip-sync alternative · Tencent")}
              {engineRow("segmentation", "MediaPipe Selfie Segmenter", "Background replacement")}
              {engineRow("whisper", "faster-whisper", "Subtitle word timings")}
              {engineRow("ffmpeg", "FFmpeg", "Post-processing & export")}
              {engineRow("elevenlabs", "ElevenLabs (optional, paid)", "Set ELEVENLABS_API_KEY on the worker to enable")}
            </div>
          </Card>
          <Card title="Start a free GPU worker">
            <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-300">
              <li>Open <code className="readout text-amber">worker/kaggle_worker.ipynb</code> in a Kaggle notebook (Accelerator: GPU T4, Internet: on), or run on your own NVIDIA GPU.</li>
              <li>Add Kaggle secrets <code className="readout">SUPABASE_URL</code> and <code className="readout">SUPABASE_SERVICE_ROLE_KEY</code>. The service key stays on the worker only.</li>
              <li>Run all cells. The worker appears here as <b>online</b> within a minute.</li>
            </ol>
            <p className="mt-3 text-xs text-ink-500">HeyGen is not integrated in this open-source build. The worker&apos;s engine registry is modular: add a provider in <code className="readout">worker/engines/</code> without touching the web app.</p>
          </Card>
        </div>
      )}
    </>
  );
}
