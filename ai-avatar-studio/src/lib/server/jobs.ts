import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { JobStage } from "@/lib/types";

export async function enqueue(sb: SupabaseClient, type: "avatar_prepare" | "voice_verify" | "video", payload: object, stages: JobStage[], projectId: string | null = null) {
  const { data, error } = await sb.rpc("enqueue_job", { p_type: type, p_payload: payload, p_project_id: projectId, p_stages: stages });
  if (error) throw new HttpError(error.message.startsWith("rate limit") ? 429 : 400, error.message);
  return data as { id: string };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function errorResponse(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  const message = e instanceof Error ? e.message : "Unexpected error";
  return Response.json({ error: message }, { status });
}
