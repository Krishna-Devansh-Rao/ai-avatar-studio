import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { enqueue, errorResponse, HttpError } from "@/lib/server/jobs";
import { VIDEO_STAGES } from "@/lib/stages";
import { validateScript, estimateDuration } from "@/lib/script";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const path = z.string().max(400).nullable();
const Settings = z.object({
  language: z.enum(["en", "hi", "hinglish"]),
  style: z.enum(["professional", "friendly", "energetic", "educational", "storytelling", "casual", "serious", "conversational"]),
  emotion: z.enum(["neutral", "happy", "excited", "serious", "curious", "confident"]),
  speed: z.number().min(0.7).max(1.4),
  aspect: z.enum(["9:16", "16:9", "1:1"]),
  resolution: z.union([z.literal(720), z.literal(1080)]),
  subtitles: z.object({
    enabled: z.boolean(), style: z.enum(["clean", "bold", "highlight"]), font_size: z.number().min(20).max(120),
    color: hex, highlight_color: hex, position: z.enum(["bottom", "middle"]), max_words: z.number().int().min(1).max(12),
  }),
  voice_volume: z.number().min(0).max(2),
  music_path: path, music_volume: z.number().min(0).max(1),
  intro_path: path, outro_path: path, logo_path: path,
  logo_position: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]),
  watermark_text: z.string().max(60), watermark_opacity: z.number().min(0).max(1),
  keying: z.enum(["segmentation", "chroma"]),
  chroma_color: hex,
});

const Body = z.object({
  project_id: z.string().uuid().nullable(),
  title: z.string().min(1).max(140),
  script: z.string().min(1).max(5000),
  avatar_id: z.string().uuid(),
  voice_id: z.string().uuid(),
  background_id: z.string().uuid().nullable(),
  settings: Settings,
  draft_only: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) throw new HttpError(401, "Sign in required");
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    const b = parsed.data;

    // Every uploaded asset path must live in the user's own folder.
    for (const p of [b.settings.music_path, b.settings.intro_path, b.settings.outro_path, b.settings.logo_path]) {
      if (p && !p.startsWith(`${user.id}/`)) throw new HttpError(403, "Asset path does not belong to you.");
    }

    // Upsert script + project (draft)
    let projectId = b.project_id;
    let scriptId: string | null = null;
    if (projectId) {
      const { data: proj } = await supabase.from("video_projects").select("id,script_id,status").eq("id", projectId).maybeSingle();
      if (!proj) throw new HttpError(404, "Project not found");
      if (!b.draft_only && (proj.status === "queued" || proj.status === "processing")) throw new HttpError(409, "This project is already generating.");
      scriptId = proj.script_id;
    }
    if (scriptId) {
      const { error } = await supabase.from("scripts").update({ title: b.title, body: b.script, language: b.settings.language }).eq("id", scriptId);
      if (error) throw new HttpError(400, error.message);
    } else {
      const { data, error } = await supabase.from("scripts").insert({ user_id: user.id, title: b.title, body: b.script, language: b.settings.language }).select("id").single();
      if (error) throw new HttpError(400, error.message);
      scriptId = data.id;
    }
    const projectRow = {
      title: b.title, script_id: scriptId, avatar_id: b.avatar_id, voice_id: b.voice_id,
      background_id: b.background_id, settings: b.settings,
    };
    if (projectId) {
      const { error } = await supabase.from("video_projects").update(projectRow).eq("id", projectId);
      if (error) throw new HttpError(400, error.message);
    } else {
      const { data, error } = await supabase.from("video_projects").insert({ ...projectRow, user_id: user.id }).select("id").single();
      if (error) throw new HttpError(400, error.message);
      projectId = data.id;
    }
    if (b.draft_only) return Response.json({ project_id: projectId });

    // Validate before queuing
    const issues = validateScript(b.script, b.settings.language);
    if (issues.length) throw new HttpError(400, issues.join(" "));
    const [{ data: avatar }, { data: voice }] = await Promise.all([
      supabase.from("avatar_profiles").select("id,status").eq("id", b.avatar_id).maybeSingle(),
      supabase.from("voice_profiles").select("id,status").eq("id", b.voice_id).maybeSingle(),
    ]);
    if (!avatar) throw new HttpError(404, "Avatar not found");
    if (avatar.status !== "ready") throw new HttpError(400, `Avatar is "${avatar.status}". Finish creating it in My Avatar first.`);
    if (!voice) throw new HttpError(404, "Voice profile not found");
    if (voice.status !== "ready") throw new HttpError(400, `Voice profile is "${voice.status}". It must be verified in Voice Studio first.`);
    if (b.background_id) {
      const { data: bg } = await supabase.from("backgrounds").select("id").eq("id", b.background_id).maybeSingle();
      if (!bg) throw new HttpError(404, "Background not found");
    }

    const job = await enqueue(supabase, "video", {
      project_id: projectId, script_id: scriptId,
      estimated_duration_sec: estimateDuration(b.script, b.settings.language, b.settings.speed),
    }, VIDEO_STAGES(), projectId);
    await supabase.from("video_projects").update({ status: "queued" }).eq("id", projectId);
    return Response.json({ project_id: projectId, job_id: job.id });
  } catch (e) {
    return errorResponse(e);
  }
}
