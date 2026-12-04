"use client";
import { useEffect, useState, useCallback } from "react";
import { signedUrl, type Bucket } from "@/lib/storage";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { GenerationJob } from "@/lib/types";

export function useSignedUrl(bucket: Bucket, path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    setError(null);
    if (!path) return;
    signedUrl(bucket, path).then((u) => alive && setUrl(u)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [bucket, path]);
  return { url, error };
}

/** Live job state: initial fetch + realtime updates + slow refresh in case realtime is not enabled. */
export function useJob(jobId: string | null | undefined) {
  const [job, setJob] = useState<GenerationJob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!jobId) return;
    const { data, error } = await supabaseBrowser().from("generation_jobs").select("*").eq("id", jobId).single();
    if (error) setError(error.message);
    else setJob(data as GenerationJob);
  }, [jobId]);

  useEffect(() => {
    if (!jobId) { setJob(null); return; }
    refresh();
    const sb = supabaseBrowser();
    const channel = sb
      .channel(`job-${jobId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "generation_jobs", filter: `id=eq.${jobId}` },
        (payload) => setJob(payload.new as GenerationJob))
      .subscribe();
    const t = setInterval(refresh, 8000);
    return () => { clearInterval(t); sb.removeChannel(channel); };
  }, [jobId, refresh]);

  return { job, error, refresh };
}

export function useUserId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    supabaseBrowser().auth.getUser().then(({ data }) => setId(data.user?.id ?? null));
  }, []);
  return id;
}
