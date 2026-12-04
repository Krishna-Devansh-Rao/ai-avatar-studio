"use client";
import { cn } from "@/lib/format";
import { LoaderCircle, Info, CircleCheck, CircleX, Ban } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({
  variant = "secondary", loading, className, children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: "bg-amber text-ink-950 hover:brightness-110 font-semibold shadow-[0_0_0_1px_rgba(255,179,71,.4),0_8px_24px_-8px_rgba(255,179,71,.5)]",
    secondary: "bg-ink-800 text-ink-100 border border-ink-600 hover:border-ink-500 hover:bg-ink-700",
    ghost: "text-ink-300 hover:text-ink-100 hover:bg-ink-800",
    danger: "bg-tally/10 text-tally border border-tally/40 hover:bg-tally/20",
  };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 h-9 text-sm transition disabled:opacity-40 disabled:cursor-not-allowed",
        styles[variant], className,
      )}
    >
      {loading && <LoaderCircle className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({ className, children, title, action, subtitle }: {
  className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode; subtitle?: ReactNode;
}) {
  return (
    <section className={cn("panel p-5 animate-rise", className)}>
      {(title || action) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-ink-400">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="label-caps mb-1.5 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-400">{hint}</span>}
    </label>
  );
}

const inputCls = "w-full rounded-lg bg-ink-900 border border-ink-600 px-3 h-9 text-sm text-ink-100 placeholder:text-ink-500 focus:outline-none focus:border-amber/70 focus:ring-2 focus:ring-amber/15";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cn(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cn(inputCls, "h-auto py-2.5 leading-relaxed", p.className)} />
);
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cn(inputCls, "pr-8", p.className)} />;

export function Badge({ tone = "neutral", children, pulse }: { tone?: "neutral" | "ok" | "warn" | "bad" | "live" | "info"; children: ReactNode; pulse?: boolean }) {
  const t = {
    neutral: "bg-ink-800 text-ink-300 border-ink-600",
    ok: "bg-signal/10 text-signal border-signal/30",
    warn: "bg-amber/10 text-amber border-amber/30",
    bad: "bg-tally/10 text-tally border-tally/30",
    live: "bg-tally/10 text-tally border-tally/30",
    info: "bg-cyan/10 text-cyan border-cyan/30",
  }[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium readout", t)}>
      {pulse && <span className="size-1.5 rounded-full bg-current animate-pulse-soft" />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<string, "neutral" | "ok" | "warn" | "bad" | "live" | "info"> = {
  ready: "ok", completed: "ok", succeeded: "ok", done: "ok", pass: "ok",
  queued: "info", pending: "neutral", draft: "neutral", uploaded: "neutral", analyzed: "info",
  running: "live", processing: "live", verifying: "live", preparing: "live",
  failed: "bad", fail: "bad", canceled: "neutral", warn: "warn",
};
export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? "neutral";
  return <Badge tone={tone} pulse={tone === "live"}>{status}</Badge>;
}

export function Alert({ tone = "info", title, children }: { tone?: "info" | "ok" | "warn" | "bad"; title?: string; children?: ReactNode }) {
  const Icon = { info: Info, ok: CircleCheck, warn: Info, bad: CircleX }[tone];
  const c = { info: "border-cyan/30 bg-cyan/5 text-cyan", ok: "border-signal/30 bg-signal/5 text-signal", warn: "border-amber/30 bg-amber/5 text-amber", bad: "border-tally/30 bg-tally/5 text-tally" }[tone];
  return (
    <div className={cn("flex gap-3 rounded-lg border px-3.5 py-3 text-sm", c)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 text-ink-200">
        {title && <p className="font-medium text-ink-100">{title}</p>}
        {children && <div className="mt-0.5 break-words">{children}</div>}
      </div>
    </div>
  );
}

export function Progress({ value, live }: { value: number; live?: boolean }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-700">
      <div
        className={cn("h-full rounded-full transition-all duration-700", live ? "bg-gradient-to-r from-amber to-tally" : "bg-signal")}
        style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function PageHeader({ title, kicker, description, action }: { title: string; kicker?: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        {kicker && <p className="label-caps mb-2 flex items-center gap-2"><span className="tally-dot" />{kicker}</p>}
        <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-ink-400">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-600 px-6 py-12 text-center">
      <div className="mb-3 text-ink-500">{icon ?? <Ban className="size-6" />}</div>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-ink-400">{children}</div>}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-ink-400">
      <LoaderCircle className="size-4 animate-spin" /> {label}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex items-center gap-2.5 text-sm text-ink-200">
      <span className={cn("relative h-5 w-9 rounded-full border transition", checked ? "border-amber/60 bg-amber/30" : "border-ink-600 bg-ink-800")}>
        <span className={cn("absolute top-0.5 size-3.5 rounded-full transition-all", checked ? "left-[18px] bg-amber" : "left-0.5 bg-ink-400")} />
      </span>
      {label}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-ink-600 bg-ink-900 p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cn("rounded-md px-3 h-8 text-sm transition", value === o.value ? "bg-ink-700 text-ink-100" : "text-ink-400 hover:text-ink-200")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
