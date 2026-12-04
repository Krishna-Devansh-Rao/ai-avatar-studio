"use client";
import { useSignedUrl } from "@/lib/hooks";
import type { Bucket } from "@/lib/storage";
import { cn } from "@/lib/format";

export function StoredVideo({ bucket, path, className, controls = true }: { bucket: Bucket; path: string | null | undefined; className?: string; controls?: boolean }) {
  const { url, error } = useSignedUrl(bucket, path);
  if (!path) return null;
  if (error) return <p className="text-xs text-tally">Could not load video: {error}</p>;
  if (!url) return <div className={cn("animate-pulse rounded-lg bg-ink-800", className)} />;
  return <video src={url} controls={controls} playsInline className={cn("rounded-lg bg-black", className)} />;
}

export function StoredImage({ bucket, path, className, alt = "" }: { bucket: Bucket; path: string | null | undefined; className?: string; alt?: string }) {
  const { url } = useSignedUrl(bucket, path);
  if (!path) return null;
  if (!url) return <div className={cn("animate-pulse rounded-lg bg-ink-800", className)} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={cn("rounded-lg object-cover", className)} />;
}

export function StoredAudio({ bucket, path }: { bucket: Bucket; path: string | null | undefined }) {
  const { url } = useSignedUrl(bucket, path);
  if (!path || !url) return null;
  return <audio src={url} controls className="w-full" />;
}
