import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { enqueue, errorResponse, HttpError } from "@/lib/server/jobs";
import { AVATAR_STAGES, VOICE_STAGES } from "@/lib/stages";

const Body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("avatar_prepare"), avatar_id: z.string().uuid() }),
  z.object({ type: z.literal("voice_verify"), voice_id: z.string().uuid() }),
]);

export async function POST(req: Request) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) throw new HttpError(401, "Sign in required");
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => i.message).join("; "));
    const body = parsed.data;

    if (body.type === "avatar_prepare") {
      const { data: a } = await supabase.from("avatar_profiles").select("id,training_video_path,photo_path,consent_confirmed,status").eq("id", body.avatar_id).maybeSingle();
      if (!a) throw new HttpError(404, "Avatar not found");
      if (!a.consent_confirmed) throw new HttpError(400, "Confirm that this is your own likeness (or you are authorized) before creating the avatar.");
      if (!a.training_video_path && !a.photo_path) throw new HttpError(400, "Upload a training video (recommended) or at least a photo first.");
      if (a.status === "preparing") throw new HttpError(409, "This avatar is already being prepared.");
      const { data: mp } = await supabase.from("motion_profiles").select("id").eq("avatar_id", a.id).maybeSingle();
      if (a.training_video_path && !mp) throw new HttpError(400, "Run the face & gesture analysis first. The avatar base clip is built from its best frontal segments.");
      const job = await enqueue(supabase, "avatar_prepare", { avatar_id: a.id }, AVATAR_STAGES());
      return Response.json({ job_id: job.id });
    }

    const { data: v } = await supabase.from("voice_profiles").select("id,status,provider,sample_transcript").eq("id", body.voice_id).maybeSingle();
    if (!v) throw new HttpError(404, "Voice profile not found");
    if (v.status === "verifying") throw new HttpError(409, "Voice is already being verified.");
    if (v.provider === "indicf5" && !v.sample_transcript?.trim()) throw new HttpError(400, "IndicF5 needs the exact transcript of your voice sample.");
    const job = await enqueue(supabase, "voice_verify", { voice_id: v.id }, VOICE_STAGES());
    return Response.json({ job_id: job.id });
  } catch (e) {
    return errorResponse(e);
  }
}
