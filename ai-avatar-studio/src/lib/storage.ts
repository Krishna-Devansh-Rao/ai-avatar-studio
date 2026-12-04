"use client";
import { supabaseBrowser } from "@/lib/supabase/client";

export type Bucket = "uploads" | "backgrounds" | "generated";

export const LIMITS = {
  image: { types: ["image/jpeg", "image/png", "image/webp"], maxMB: 15 },
  // Supabase Free caps every file at 50 MB (Pro: up to 500 GB). Raise these if you upgrade.
  video: { types: ["video/mp4", "video/webm", "video/quicktime"], maxMB: 50 },
  audio: { types: ["audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp4", "audio/webm", "audio/ogg", "audio/x-m4a"], maxMB: 25 },
} as const;

export function checkFile(file: File, kind: keyof typeof LIMITS): string | null {
  const lim = LIMITS[kind];
  const type = file.type.split(";")[0];
  if (!(lim.types as readonly string[]).includes(type))
    return `Unsupported file type "${file.type || "unknown"}". Allowed: ${lim.types.join(", ")}`;
  if (file.size > lim.maxMB * 1024 * 1024)
    return `File is ${(file.size / 1048576).toFixed(0)} MB; the limit is ${lim.maxMB} MB.${kind === "video" ? " Trim it or export at 1080p/720p with a lower bitrate (HandBrake \"Fast 1080p30\" works well)." : ""}`;
  if (file.size === 0) return "File is empty.";
  return null;
}

const ext = (file: File) => {
  const fromName = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (fromName && fromName.length <= 5) return fromName;
  const t = file.type.split(";")[0];
  return ({ "video/webm": "webm", "audio/webm": "webm", "video/mp4": "mp4", "audio/wav": "wav", "image/png": "png", "image/jpeg": "jpg" } as Record<string, string>)[t] ?? "bin";
};

/** Uploads into "<userId>/<folder>/<uuid>.<ext>". Storage RLS only allows a user's own folder. */
export async function uploadUserFile(bucket: Bucket, folder: string, file: File, kind: keyof typeof LIMITS) {
  const problem = checkFile(file, kind);
  if (problem) throw new Error(problem);
  const supabase = supabaseBrowser();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("You are signed out. Sign in again to upload.");
  const path = `${auth.user.id}/${folder}/${crypto.randomUUID()}.${ext(file)}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: file.type.split(";")[0],
    upsert: false,
  });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return path;
}

export async function signedUrl(bucket: Bucket, path: string, expiresIn = 3600) {
  const { data, error } = await supabaseBrowser().storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function removeFiles(bucket: Bucket, paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => Boolean(p));
  if (!list.length) return;
  const { error } = await supabaseBrowser().storage.from(bucket).remove(list);
  if (error) throw new Error(`Could not delete files: ${error.message}`);
}
