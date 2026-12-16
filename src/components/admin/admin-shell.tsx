"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  BookOpenText,
  Building2,
  ClipboardList,
  LayoutDashboard,
  Megaphone,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useAdminAccess } from "@/components/admin/admin-access";
import { areaOfPath, PLATFORM_AREAS, type PlatformArea } from "@/lib/platform-areas";
import { createClient } from "@/lib/supabase/client";

const ICONS: Record<PlatformArea, LucideIcon> = {
  results: LayoutDashboard,
  ads: Megaphone,
  users: Users,
  scripts: BookOpenText,
  notifications: Bell,
  requests: ClipboardList,
  flows: Workflow,
};

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { can, hasAccount } = useAdminAccess();
  const tabs = PLATFORM_AREAS.filter((area) => can(area.key)).map((area) => ({ ...area, icon: ICONS[area.key] }));
  const current = areaOfPath(pathname);
  const allowed = can(current);
  const home = tabs[0]?.href;

  // Signing in lands on /admin: whoever has no Resultados goes to their first area.
  useEffect(() => {
    if (!allowed && home) router.replace(home);
  }, [allowed, home, router]);

  const leave = async () => {
    await createClient().auth.signOut();
    window.location.href = "/login";
  };

  return (
    <div className="min-h-screen bg-[#f0f0f1] text-[#1d2327] lg:pl-56">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-56 flex-col bg-[#1d2327] text-[#f0f0f1] lg:flex">
        <div className="border-b border-white/10 px-4 py-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e10073]">Malybo</p>
          <p className="mt-1 text-sm font-semibold">Administração</p>
        </div>
        <nav className="flex-1 py-3" aria-label="Administração da plataforma">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = current === tab.key;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "flex items-center gap-3 border-l-4 border-[#e10073] bg-[#2271b1]/20 px-4 py-2.5 text-sm font-medium text-white"
                    : "flex items-center gap-3 border-l-4 border-transparent px-4 py-2.5 text-sm text-[#c3c4c7] hover:bg-white/5 hover:text-white"
                }
              >
                <Icon className="size-4" />
                {tab.label}
              </Link>
            );
          })}
        </nav>
        {hasAccount ? (
          <Link href="/dashboard" className="border-t border-white/10 px-4 py-4 text-sm text-[#c3c4c7] hover:text-white">
            Voltar ao CRM
          </Link>
        ) : (
          <button type="button" onClick={() => void leave()} className="border-t border-white/10 px-4 py-4 text-left text-sm text-[#c3c4c7] hover:text-white">
            Sair
          </button>
        )}
      </aside>

      <div className="border-b border-[#dcdcde] bg-white lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <p className="text-sm font-semibold">Administração</p>
          {hasAccount ? (
            <Link href="/dashboard" className="text-sm text-[#2271b1]">CRM</Link>
          ) : (
            <button type="button" onClick={() => void leave()} className="text-sm text-[#2271b1]">Sair</button>
          )}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label="Administração da plataforma">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              className={
                current === tab.key
                  ? "rounded-full bg-[#1d2327] px-3 py-1.5 text-sm text-white"
                  : "rounded-full px-3 py-1.5 text-sm text-[#50575e]"
              }
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>

      <main className="crm-motion px-4 py-6 sm:px-8">
        <header className="mb-5 flex items-center gap-2 text-[#1d2327]">
          <Building2 className="size-5 text-[#e10073]" />
          <div>
            <h1 className="text-2xl font-normal">Administração da plataforma</h1>
            <p className="text-sm text-[#646970]">Resultados das contas, usuários e permissões.</p>
          </div>
        </header>
        {allowed ? children : null}
      </main>
    </div>
  );
}
