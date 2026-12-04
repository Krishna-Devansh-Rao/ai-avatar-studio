"use client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { removeFiles } from "@/lib/storage";

export async function duplicateProject(id: string) {
  const sb = supabaseBrowser();
  const { data: auth } = await sb.auth.getUser();
  const uid = auth.user!.id;
  const { data: p, error } = await sb.from("video_projects").select("*, scripts(*)").eq("id", id).single();
  if (error) throw new Error(error.message);
  let scriptId: string | null = null;
  const sc = p.scripts as { title: string; body: string; language: string } | null;
  if (sc) {
    const { data, error: e } = await sb.from("scripts").insert({ user_id: uid, title: `${sc.title} (copy)`, body: sc.body, language: sc.language }).select("id").single();
    if (e) throw new Error(e.message);
    scriptId = data.id;
  }
  const { data: np, error: e2 } = await sb.from("video_projects").insert({
    user_id: uid, title: `${p.title} (copy)`, script_id: scriptId, avatar_id: p.avatar_id, voice_id: p.voice_id,
    background_id: p.background_id, settings: p.settings, status: "draft",
  }).select("id").single();
  if (e2) throw new Error(e2.message);
  const { data: broll } = await sb.from("broll_assets").select("*").eq("project_id", id);
  if (broll?.length) {
    await sb.from("broll_assets").insert(broll.filter((b) => b.source === "pexels").map((b) => {
      const copy = { ...b, project_id: np.id };
      delete copy.id;
      delete copy.created_at;
      return copy;
    }));
  }
  return np.id as string;
}

/** Deletes a project, its generated videos and uploaded B-roll from storage, then the rows. */
export async function deleteProject(id: string) {
  const sb = supabaseBrowser();
  const { data: gens } = await sb.from("video_generations").select("output_path,thumbnail_path").eq("project_id", id);
  const { data: jobs } = await sb.from("generation_jobs").select("artifacts").eq("project_id", id);
  const { data: broll } = await sb.from("broll_assets").select("storage_path,source").eq("project_id", id);
  const { data: p } = await sb.from("video_projects").select("script_id").eq("id", id).single();
  const artifactPaths = (jobs ?? []).flatMap((j) => Object.values((j.artifacts ?? {}) as Record<string, unknown>).filter((v): v is string => typeof v === "string" && v.includes("/")));
  await removeFiles("generated", [...(gens ?? []).flatMap((g) => [g.output_path, g.thumbnail_path]), ...artifactPaths]);
  await removeFiles("uploads", (broll ?? []).filter((b) => b.source === "upload").map((b) => b.storage_path));
  const { error } = await sb.from("video_projects").delete().eq("id", id);
  if (error) throw new Error(error.message);
  if (p?.script_id) await sb.from("scripts").delete().eq("id", p.script_id);
}
