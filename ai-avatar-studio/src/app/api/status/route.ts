import { requireUser } from "@/lib/supabase/server";
import { errorResponse, HttpError } from "@/lib/server/jobs";

export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    if (!user) throw new HttpError(401, "Sign in required");
    const t0 = Date.now();
    const { error: dbError } = await supabase.from("user_profiles").select("id").limit(1);
    const dbMs = Date.now() - t0;
    const { error: stError } = await supabase.storage.from("uploads").list(user.id, { limit: 1 });
    const { data: workers } = await supabase.from("worker_heartbeats").select("*").order("last_seen", { ascending: false }).limit(5);

    let pexels: { configured: boolean; ok?: boolean; error?: string } = { configured: Boolean(process.env.PEXELS_API_KEY) };
    if (process.env.PEXELS_API_KEY) {
      const r = await fetch("https://api.pexels.com/v1/search?query=office&per_page=1", {
        headers: { Authorization: process.env.PEXELS_API_KEY }, signal: AbortSignal.timeout(6000),
      }).catch((e: Error) => ({ ok: false, status: 0, statusText: e.message }) as Response);
      pexels = { configured: true, ok: r.ok, error: r.ok ? undefined : `HTTP ${r.status} ${r.statusText}` };
    }

    return Response.json({
      database: { ok: !dbError, latency_ms: dbMs, error: dbError?.message },
      storage: { ok: !stError, error: stError?.message },
      pexels,
      workers: (workers ?? []).map((w) => ({ ...w, online: Date.now() - new Date(w.last_seen).getTime() < 90_000 })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
