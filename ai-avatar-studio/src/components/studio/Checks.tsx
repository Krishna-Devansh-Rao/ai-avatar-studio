import type { Check } from "@/lib/media/audio";
import { cn } from "@/lib/format";

export function ChecksList({ checks }: { checks: Check[] }) {
  return (
    <ul className="divide-y divide-ink-700 rounded-xl border border-ink-700">
      {checks.map((c) => (
        <li key={c.key} className="flex items-start gap-3 px-4 py-2.5 text-sm">
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full",
            c.level === "pass" ? "bg-signal" : c.level === "warn" ? "bg-amber" : "bg-tally")} />
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-3">
              <span>{c.label}</span>
              <span className="readout text-xs text-ink-300">{c.value}</span>
            </div>
            {c.advice && <p className="mt-0.5 text-xs text-ink-400">{c.advice}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
