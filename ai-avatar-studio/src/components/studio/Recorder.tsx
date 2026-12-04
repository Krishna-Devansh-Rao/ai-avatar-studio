"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, Mic, Square, Circle } from "lucide-react";
import { Alert, Button } from "@/components/ui";

function pickMime(kind: "video" | "audio") {
  const opts = kind === "video"
    ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return opts.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

/** Records from camera+mic (video) or mic only (audio) and returns a File. */
export function Recorder({ kind, onRecorded, maxSeconds = 180 }: { kind: "video" | "audio"; onRecorded: (f: File) => void; maxSeconds?: number }) {
  const preview = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [state, setState] = useState<"idle" | "ready" | "recording">("idle");
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  useEffect(() => {
    if (state !== "recording") return;
    const t = setInterval(() => setSecs((s) => {
      if (s + 1 >= maxSeconds) rec.current?.stop();
      return s + 1;
    }), 1000);
    return () => clearInterval(t);
  }, [state, maxSeconds]);

  async function enable() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        video: kind === "video" ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 }, facingMode: "user" } : false,
      });
      stream.current = s;
      if (preview.current && kind === "video") { preview.current.srcObject = s; await preview.current.play(); }
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Float32Array(an.fftSize);
      const tick = () => {
        if (!stream.current) return ctx.close();
        an.getFloatTimeDomainData(buf);
        setLevel(Math.min(1, Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length) * 4));
        requestAnimationFrame(tick);
      };
      tick();
      setState("ready");
    } catch (e) {
      setError(`Could not access ${kind === "video" ? "camera/microphone" : "microphone"}: ${(e as Error).message}`);
    }
  }

  function start() {
    if (!stream.current) return;
    const mime = pickMime(kind);
    const r = new MediaRecorder(stream.current, mime ? { mimeType: mime, videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 160_000 } : undefined);
    chunks.current = [];
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.onstop = () => {
      const type = (r.mimeType || mime || (kind === "video" ? "video/webm" : "audio/webm")).split(";")[0];
      const blob = new Blob(chunks.current, { type });
      const file = new File([blob], `${kind}-recording.${type.includes("mp4") ? "mp4" : "webm"}`, { type });
      setState("ready");
      onRecorded(file);
    };
    rec.current = r;
    r.start(1000);
    setSecs(0);
    setState("recording");
  }

  return (
    <div className="space-y-3">
      {kind === "video" && (
        <div className="relative aspect-video overflow-hidden rounded-xl border border-ink-700 bg-black">
          <video ref={preview} muted playsInline className="size-full -scale-x-100 object-cover" />
          {state === "idle" && <div className="absolute inset-0 grid place-items-center text-sm text-ink-400">Camera off</div>}
          {state === "recording" && (
            <div className="absolute left-3 top-3 flex items-center gap-2 rounded-md bg-black/70 px-2 py-1 readout text-xs">
              <span className="tally-dot animate-pulse-soft" /> REC {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
            </div>
          )}
          <div className="pointer-events-none absolute inset-[18%_30%] rounded-[45%] border border-white/20" />
        </div>
      )}
      {state !== "idle" && (
        <div className="flex items-center gap-3">
          <span className="label-caps">Mic</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded bg-ink-700">
            <div className={`h-full transition-[width] ${level > 0.9 ? "bg-tally" : "bg-signal"}`} style={{ width: `${level * 100}%` }} />
          </div>
          {kind === "audio" && state === "recording" && <span className="readout text-xs text-tally">● {secs}s</span>}
        </div>
      )}
      {error && <Alert tone="bad">{error}</Alert>}
      <div className="flex gap-2">
        {state === "idle" && <Button onClick={enable}>{kind === "video" ? <Camera className="size-4" /> : <Mic className="size-4" />} Enable {kind === "video" ? "camera" : "microphone"}</Button>}
        {state === "ready" && <Button variant="primary" onClick={start}><Circle className="size-3 fill-current" /> Start recording</Button>}
        {state === "recording" && <Button variant="danger" onClick={() => rec.current?.stop()}><Square className="size-3 fill-current" /> Stop</Button>}
      </div>
    </div>
  );
}
