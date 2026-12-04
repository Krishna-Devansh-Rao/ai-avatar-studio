"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Alert, Button, Field, Input } from "@/components/ui";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    setLoading(true);
    setError(null);
    const { data, error } = await supabaseBrowser().auth.signUp({
      email, password,
      options: { data: { full_name: name }, emailRedirectTo: `${location.origin}/auth/callback?next=/dashboard` },
    });
    setLoading(false);
    if (error) return setError(error.message);
    if (data.session) { router.replace("/dashboard"); router.refresh(); }
    else setSent(true);
  }

  if (sent)
    return (
      <div className="space-y-4">
        <h2 className="text-2xl font-semibold">Check your inbox</h2>
        <Alert tone="ok">We sent a confirmation link to <b>{email}</b>. Open it to activate your account.</Alert>
        <Link href="/login" className="text-sm text-amber">Back to sign in</Link>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="mb-6">
        <h2 className="text-2xl font-semibold tracking-tight">Create your studio</h2>
        <p className="mt-1 text-sm text-ink-400">Your avatars and voices stay private to your account.</p>
      </div>
      {error && <Alert tone="bad">{error}</Alert>}
      <Field label="Full name"><Input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
      <Field label="Password" hint="At least 8 characters"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
      <Button variant="primary" className="w-full" loading={loading}>Create account</Button>
      <p className="text-sm text-ink-400">Already registered? <Link href="/login" className="text-amber">Sign in</Link></p>
    </form>
  );
}
