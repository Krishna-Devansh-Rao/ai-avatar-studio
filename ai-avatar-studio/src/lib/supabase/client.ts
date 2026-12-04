"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

let client: SupabaseClient | null = null;

export function supabaseBrowser(): SupabaseClient {
  if (!client) {
    const { url, anonKey } = publicEnv();
    client = createBrowserClient(url, anonKey) as unknown as SupabaseClient;
  }
  return client;
}
