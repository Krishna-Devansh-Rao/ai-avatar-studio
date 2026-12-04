import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { Sidebar } from "@/components/studio/Sidebar";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("user_profiles").select("full_name").eq("id", user.id).maybeSingle();
  return (
    <div className="flex min-h-screen">
      <Sidebar name={profile?.full_name || user.email || "You"} email={user.email ?? ""} />
      <main className="min-w-0 flex-1 px-5 py-8 md:px-10 lg:pl-[calc(15rem+2.5rem)]">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
