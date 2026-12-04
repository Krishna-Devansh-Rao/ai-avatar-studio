"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Alert, Button, Card, Field, Input, PageHeader } from "@/components/ui";

async function wipeFolder(bucket: "uploads" | "backgrounds" | "generated", prefix: string): Promise<number> {
  const sb = supabaseBrowser();
  let removed = 0;
  const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error) throw new Error(error.message);
  const files = (data ?? []).filter((f) => f.id).map((f) => `${prefix}/${f.name}`);
  const dirs = (data ?? []).filter((f) => !f.id).map((f) => `${prefix}/${f.name}`);
  for (const d of dirs) removed += await wipeFolder(bucket, d);
  if (files.length) {
    const { error: e } = await sb.storage.from(bucket).remove(files);
    if (e) throw new Error(e.message);
    removed += files.length;
  }
  return removed;
}

export default function AccountPage() {
  const sb = supabaseBrowser();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    sb.auth.getUser().then(async ({ data }) => {
      setEmail(data.user?.email ?? "");
      const { data: p } = await sb.from("user_profiles").select("full_name").eq("id", data.user!.id).single();
      setName(p?.full_name ?? "");
    });
  }, [sb]);

  async function saveProfile() {
    setBusy("profile");
    const { data } = await sb.auth.getUser();
    const { error } = await sb.from("user_profiles").update({ full_name: name }).eq("id", data.user!.id);
    setBusy(null);
    setMsg(error ? { tone: "bad", text: error.message } : { tone: "ok", text: "Profile saved." });
    router.refresh();
  }
  async function changePw() {
    if (pw.length < 8) return setMsg({ tone: "bad", text: "Use at least 8 characters." });
    setBusy("pw");
    const { error } = await sb.auth.updateUser({ password: pw });
    setBusy(null); setPw("");
    setMsg(error ? { tone: "bad", text: error.message } : { tone: "ok", text: "Password updated." });
  }
  async function wipe() {
    setBusy("wipe"); setMsg(null);
    try {
      const { data } = await sb.auth.getUser();
      const uid = data.user!.id;
      let n = 0;
      for (const b of ["uploads", "backgrounds", "generated"] as const) n += await wipeFolder(b, uid);
      for (const t of ["video_projects", "scripts", "avatar_profiles", "voice_profiles", "backgrounds", "broll_assets"]) {
        const { error } = await sb.from(t).delete().eq("user_id", uid);
        if (error) throw new Error(`${t}: ${error.message}`);
      }
      setMsg({ tone: "ok", text: `Deleted ${n} files and all avatars, voices, scripts, projects and backgrounds.` });
      setConfirmText("");
    } catch (e) { setMsg({ tone: "bad", text: (e as Error).message }); }
    setBusy(null);
  }

  return (
    <>
      <PageHeader kicker="Account" title="Account Settings" />
      {msg && <div className="mb-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      <div className="grid max-w-4xl gap-6 md:grid-cols-2">
        <Card title="Profile">
          <div className="space-y-3">
            <Field label="Email"><Input value={email} disabled /></Field>
            <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button onClick={saveProfile} loading={busy === "profile"}>Save profile</Button>
          </div>
        </Card>
        <Card title="Password">
          <div className="space-y-3">
            <Field label="New password"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
            <Button onClick={changePw} loading={busy === "pw"}>Update password</Button>
          </div>
        </Card>
        <Card title="Delete all my data" className="md:col-span-2 border-tally/30">
          <p className="text-sm text-ink-300">Permanently removes every photo, training video, voice sample, cloned voice preview, background and rendered video from storage, then deletes the database records. Your login stays so you can start over.</p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Field label='Type "DELETE" to confirm'><Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="w-48" /></Field>
            <Button variant="danger" disabled={confirmText !== "DELETE"} loading={busy === "wipe"} onClick={wipe}>Delete everything</Button>
          </div>
        </Card>
      </div>
    </>
  );
}
