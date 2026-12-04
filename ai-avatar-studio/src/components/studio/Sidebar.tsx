"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard, UserRound, ScanFace, Mic, Clapperboard, Image as ImageIcon, FolderKanban, Film,
  KeyRound, Settings, LogOut, Menu, X,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cn } from "@/lib/format";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/avatar", label: "My Avatar", icon: UserRound },
  { href: "/analysis", label: "Video Analysis", icon: ScanFace },
  { href: "/voice", label: "Voice Studio", icon: Mic },
  { href: "/generate", label: "Script to Video", icon: Clapperboard, hot: true },
  { href: "/backgrounds", label: "Background Studio", icon: ImageIcon },
  { href: "/projects", label: "My Projects", icon: FolderKanban },
  { href: "/library", label: "Video Library", icon: Film },
  { href: "/settings/api", label: "API Settings", icon: KeyRound },
  { href: "/settings/account", label: "Account Settings", icon: Settings },
];

export function Sidebar({ name, email }: { name: string; email: string }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function signOut() {
    await supabaseBrowser().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="fixed left-4 top-4 z-30 rounded-lg border border-ink-600 bg-ink-900 p-2 lg:hidden" aria-label="Open menu">
        <Menu className="size-4" />
      </button>
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn(
        "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-ink-700 bg-ink-900/95 backdrop-blur transition-transform lg:translate-x-0",
        open ? "translate-x-0" : "-translate-x-full",
      )}>
        <div className="flex h-16 items-center justify-between px-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="tally-dot animate-pulse-soft" />
            <span className="readout text-[13px] font-medium tracking-wide">AVATAR STUDIO</span>
          </Link>
          <button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-4" /></button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
          {NAV.map(({ href, label, icon: Icon, hot }, i) => {
            const active = path === href || path.startsWith(href + "/");
            return (
              <Link key={href} href={href} onClick={() => setOpen(false)}
                className={cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition",
                  active ? "bg-ink-800 text-ink-100 shadow-[inset_2px_0_0_var(--color-amber)]" : "text-ink-400 hover:bg-ink-850 hover:text-ink-200",
                )}>
                <span className="readout w-4 text-[10px] text-ink-500">{String(i + 1).padStart(2, "0")}</span>
                <Icon className={cn("size-4", active && "text-amber")} />
                <span className="flex-1">{label}</span>
                {hot && <span className="size-1.5 rounded-full bg-tally" />}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-ink-700 p-3">
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-ink-500">{email}</p>
          </div>
          <button onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-ink-400 hover:bg-ink-800 hover:text-ink-100">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
