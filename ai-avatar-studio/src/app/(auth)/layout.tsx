export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-ink-700 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(600px_400px_at_30%_30%,rgba(255,179,71,.12),transparent_70%)]" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-2.5">
            <span className="tally-dot animate-pulse-soft" />
            <span className="readout text-sm tracking-wide">AI AVATAR STUDIO</span>
          </div>
          <div>
            <p className="label-caps mb-4">Your digital twin · REC</p>
            <h1 className="max-w-md text-4xl font-semibold leading-tight tracking-tight">
              Record yourself once.<br />
              <span className="text-amber">Write scripts forever.</span>
            </h1>
            <ol className="readout mt-10 space-y-2 text-sm text-ink-400">
              {["Upload photo + training video", "Analyze face & gestures", "Clone your voice", "Type a script → get an MP4"].map((s, i) => (
                <li key={s}><span className="text-ink-500">0{i + 1}</span>&nbsp;&nbsp;{s}</li>
              ))}
            </ol>
          </div>
          <p className="readout text-xs text-ink-500">Open-source stack · runs on your own GPU worker</p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </main>
  );
}
