import { requireUser } from "@/lib/supabase/server";
import { errorResponse, HttpError } from "@/lib/server/jobs";

// Simple in-memory per-user rate limit (per server instance).
const hits = new Map<string, number[]>();

export async function GET(req: Request) {
  try {
    const { user } = await requireUser();
    if (!user) throw new HttpError(401, "Sign in required");
    const key = process.env.PEXELS_API_KEY;
    if (!key) throw new HttpError(503, "PEXELS_API_KEY is not set on the server. Add a free key from pexels.com/api to .env.local to enable stock search.");

    const now = Date.now();
    const recent = (hits.get(user.id) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 30) throw new HttpError(429, "Too many stock searches. Wait a minute.");
    hits.set(user.id, [...recent, now]);

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
    const type = url.searchParams.get("type") === "videos" ? "videos" : "photos";
    const orientation = url.searchParams.get("orientation") ?? "";
    if (!q) throw new HttpError(400, "Search query is empty");

    const endpoint = type === "videos" ? "https://api.pexels.com/videos/search" : "https://api.pexels.com/v1/search";
    const params = new URLSearchParams({ query: q, per_page: "18" });
    if (["landscape", "portrait", "square"].includes(orientation)) params.set("orientation", orientation);
    const r = await fetch(`${endpoint}?${params}`, { headers: { Authorization: key }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new HttpError(r.status === 429 ? 429 : 502, `Pexels error ${r.status}: ${await r.text().catch(() => "")}`.slice(0, 300));
    const data = await r.json();

    type PexelsPhoto = { id: number; alt: string; photographer: string; url: string; src: { large2x: string; medium: string } };
    type PexelsVideo = { id: number; url: string; user: { name: string }; image: string; duration: number; video_files: { link: string; width: number; height: number; quality: string; file_type: string }[] };
    const items = type === "photos"
      ? (data.photos as PexelsPhoto[]).map((p) => ({ id: p.id, kind: "image", preview: p.src.medium, file: p.src.large2x, attribution: `Photo by ${p.photographer} on Pexels`, page: p.url, alt: p.alt }))
      : (data.videos as PexelsVideo[]).map((v) => {
          const files = v.video_files.filter((f) => f.file_type === "video/mp4").sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
          const best = files.find((f) => (f.width ?? 0) <= 1920) ?? files[0];
          return { id: v.id, kind: "video", preview: v.image, file: best?.link, duration: v.duration, attribution: `Video by ${v.user.name} on Pexels`, page: v.url };
        }).filter((v) => v.file);
    return Response.json({ items });
  } catch (e) {
    return errorResponse(e);
  }
}
