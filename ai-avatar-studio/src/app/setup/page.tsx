export default function SetupPage() {
  return (
    <main className="mx-auto max-w-2xl p-10">
      <p className="label-caps mb-3 flex items-center gap-2"><span className="tally-dot" /> Setup required</p>
      <h1 className="text-3xl font-semibold tracking-tight">Connect Supabase to start</h1>
      <p className="mt-3 text-ink-400">The app can&apos;t run without a database. Nothing is faked: add your Supabase project keys and restart.</p>
      <ol className="mt-8 space-y-4 text-sm text-ink-200">
        <li><b>1.</b> Create a free project at supabase.com.</li>
        <li><b>2.</b> In the SQL editor, run <code className="readout text-amber">supabase/migrations/0001_init.sql</code>.</li>
        <li><b>3.</b> Copy <code className="readout">.env.example</code> to <code className="readout">.env.local</code> and fill in:
          <pre className="panel readout mt-2 p-4 text-xs text-ink-300">{`NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
PEXELS_API_KEY=            # optional, free at pexels.com/api`}</pre>
        </li>
        <li><b>4.</b> Restart <code className="readout">npm run dev</code>.</li>
      </ol>
    </main>
  );
}
