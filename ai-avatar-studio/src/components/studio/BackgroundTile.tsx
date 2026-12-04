"use client";
import type { Background } from "@/lib/types";
import { useSignedUrl } from "@/lib/hooks";
import { cn } from "@/lib/format";

export function bgCss(color: string | null) {
  if (!color) return "#111";
  if (color.startsWith("gradient:")) {
    const [a, b] = color.slice(9).split(",");
    return `linear-gradient(160deg, ${a}, ${b})`;
  }
  return color;
}

/** Renders a background (color/gradient, uploaded file or Pexels URL). */
export function BackgroundView({ bg, className, children }: { bg: Background | null; className?: string; children?: React.ReactNode }) {
  const { url } = useSignedUrl("backgrounds", bg?.source === "upload" ? bg.storage_path : null);
  const src = bg?.source === "upload" ? url : bg?.kind === "video" ? bg?.remote_url : bg?.preview_url ?? bg?.remote_url;
  return (
    <div className={cn("relative overflow-hidden bg-ink-800", className)} style={bg?.kind === "color" ? { background: bgCss(bg.color) } : undefined}>
      {bg && bg.kind === "image" && src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="absolute inset-0 size-full object-cover" />
      )}
      {bg && bg.kind === "video" && src && <video src={src} muted autoPlay loop playsInline className="absolute inset-0 size-full object-cover" />}
      {!bg && <div className="absolute inset-0 grid place-items-center text-xs text-ink-400">Original background</div>}
      {children}
    </div>
  );
}
