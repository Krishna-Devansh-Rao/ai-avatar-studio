"use client";
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/format";
import { checkFile, LIMITS } from "@/lib/storage";

export function FileDrop({ kind, onFile, label, hint, disabled }: {
  kind: keyof typeof LIMITS; onFile: (f: File) => void; label: string; hint?: string; disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const take = (f?: File | null) => {
    if (!f) return;
    const problem = checkFile(f, kind);
    setErr(problem);
    if (!problem) onFile(f);
  };
  return (
    <div>
      <button type="button" disabled={disabled}
        onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); }}
        className={cn("flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition disabled:opacity-40",
          over ? "border-amber bg-amber/5" : "border-ink-600 hover:border-ink-500 hover:bg-ink-850")}>
        <Upload className="size-5 text-ink-400" />
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-ink-500">{hint ?? `${LIMITS[kind].types.map((t) => t.split("/")[1]).join(", ")} · max ${LIMITS[kind].maxMB} MB`}</span>
      </button>
      <input ref={ref} type="file" hidden accept={LIMITS[kind].types.join(",")} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      {err && <p className="mt-2 text-xs text-tally">{err}</p>}
    </div>
  );
}
