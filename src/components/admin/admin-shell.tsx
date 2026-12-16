"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bell,
  BookOpenText,
  ClipboardList,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Megaphone,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useAdminAccess } from "@/components/admin/admin-access";
import { HoverWarm } from "@/components/layout/hover-warm";
import { ThemeSwitch } from "@/components/layout/theme-toggle";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useGlassTheme } from "@/hooks/use-glass-theme";
import { applyGlassState } from "@/lib/glass-theme";
import { areaOfPath, PLATFORM_AREAS, type PlatformArea } from "@/lib/platform-areas";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
// Serves what the hover already loaded; must be in place before the first read.
import "@/lib/warm-fetch";

type Tab = { key: PlatformArea; href: string; label: string; icon: LucideIcon };

const ICONS: Record<PlatformArea, LucideIcon> = {
  results: LayoutDashboard,
  ads: Megaphone,
  users: Users,
  scripts: BookOpenText,
  notifications: Bell,
  requests: ClipboardList,
  flows: Workflow,
};

/** Areas in the phone bar; the others go under "Mais", which is always there. */
const BAR_AREAS = 4;

async function leave() {
  await createClient().auth.signOut();
  window.location.href = "/login";
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { can, hasAccount, themeKey } = useAdminAccess();
  const { state: theme } = useGlassTheme(themeKey);
  const tabs: Tab[] = PLATFORM_AREAS.filter((area) => can(area.key)).map((area) => ({ ...area, icon: ICONS[area.key] }));
  const current = areaOfPath(pathname);
  const allowed = can(current);
  const home = tabs[0]?.href;
  const title = PLATFORM_AREAS.find((area) => area.key === current)?.label;
  const hasBar = tabs.length > 1;

  // Signing in lands on /admin: whoever has no Resultados goes to their first area.
  useEffect(() => {
    if (!allowed && home) router.replace(home);
  }, [allowed, home, router]);

  useEffect(() => applyGlassState(theme), [theme]);

  const exitClass =
    "flex min-h-12 shrink-0 items-center gap-3 border-t border-white/10 px-6 text-sm text-white/80 hover:bg-white/10 hover:text-white";

  return (
    <div className={cn("admin-shell flex h-dvh overflow-hidden bg-background text-foreground", hasBar && "max-lg:[--admin-bar:88px]")}>
      <HoverWarm />
      <aside className="crm-sidebar flex h-full w-60 shrink-0 flex-col text-white max-lg:hidden">
        <div className="shrink-0 border-b border-white/10 px-5 py-3">
          <Image
            unoptimized
            width={150}
            height={36}
            src="https://agencia.malybo.com.br/wp-content/uploads/2026/09/LOGO-CRM.png"
            alt="CRM Malybo"
            className="h-8 w-auto max-w-[150px] object-contain"
          />
          <p className="mt-1 text-xs font-medium text-white/80">Administração</p>
        </div>
        <nav className="flex-1 overflow-y-auto py-4" aria-label="Administração da plataforma">
          <ul className="flex flex-col gap-1">
            {tabs.map((tab) => (
              <li key={tab.key}>
                <Link
                  href={tab.href}
                  aria-current={current === tab.key ? "page" : undefined}
                  className={cn(
                    "crm-sidebar-item flex items-center gap-3 px-3 py-2 text-sm font-medium",
                    current === tab.key ? "crm-sidebar-item-active" : "text-white/80 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <tab.icon className="size-4" />
                  {tab.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {hasAccount ? (
          <Link href="/dashboard" className={exitClass}>
            <ArrowLeft className="size-4" /> Voltar ao CRM
          </Link>
        ) : (
          <button type="button" onClick={() => void leave()} className={exitClass}>
            <LogOut className="size-4" /> Sair
          </button>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 px-4 pt-[calc(10px+env(safe-area-inset-top))] pb-3 sm:px-6 lg:h-16 lg:px-8 lg:py-0">
          <h1 className="min-w-0 truncate text-[28px] leading-tight font-semibold tracking-tight lg:text-2xl">{title}</h1>
          <div className="flex shrink-0 items-center gap-2">
            <ThemeSwitch
              themeKey={themeKey}
              className="max-lg:size-12 max-lg:border-0 max-lg:bg-[var(--m-round)] max-lg:text-foreground max-lg:shadow-none"
            />
            {!hasBar && <ExitButton hasAccount={hasAccount} />}
          </div>
        </header>
        <main className="app-canvas min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-4 max-lg:pt-1 max-lg:pb-[calc(24px+var(--admin-bar,0px)+env(safe-area-inset-bottom))] sm:p-6 lg:px-8 lg:pt-2">
          <div key={pathname} className="crm-page-enter mx-auto min-h-full max-w-[1600px]">
            {allowed ? children : null}
          </div>
        </main>
      </div>

      {hasBar && <AdminTabBar tabs={tabs} current={current} hasAccount={hasAccount} />}
    </div>
  );
}

/** For whoever has a single area and so no bar with "Mais". */
function ExitButton({ hasAccount }: { hasAccount: boolean }) {
  const className = "flex size-12 items-center justify-center rounded-full bg-[var(--m-round)] active:scale-95 lg:hidden";
  return hasAccount ? (
    <Link href="/dashboard" aria-label="Voltar ao CRM" className={className}>
      <ArrowLeft className="size-[21px]" />
    </Link>
  ) : (
    <button type="button" aria-label="Sair" onClick={() => void leave()} className={className}>
      <LogOut className="size-[21px]" />
    </button>
  );
}

/** Phone navigation, same floating pill as the CRM. */
function AdminTabBar({ tabs, current, hasAccount }: { tabs: Tab[]; current: PlatformArea; hasAccount: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = tabs.slice(0, BAR_AREAS);
  const rest = tabs.slice(BAR_AREAS);
  const inMore = rest.some((tab) => tab.key === current);
  const itemClass = (active: boolean) =>
    cn(
      "flex h-[48px] w-full items-center justify-center rounded-full transition-[background-color,color,transform] duration-300 select-none active:scale-95 motion-reduce:transition-none [-webkit-tap-highlight-color:transparent]",
      active ? "bg-primary px-2.5 text-white" : "bg-[var(--m-bar-item)] text-[var(--m-bar-icon)]",
    );
  const cellClass = (active: boolean) =>
    cn("min-w-0 basis-0 transition-[flex-grow] duration-300 motion-reduce:transition-none", active ? "grow-[2.7]" : "grow");
  const body = (Icon: LucideIcon, label: string, active: boolean) => (
    <>
      <Icon className="size-[21px] shrink-0" strokeWidth={1.9} />
      {active && <span className="ml-1.5 truncate text-[14px] font-semibold">{label}</span>}
    </>
  );
  const rowClass = "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-base font-medium hover:bg-muted";

  return (
    <nav
      aria-label="Administração da plataforma"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pt-8 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden"
    >
      <span aria-hidden="true" className="m-bar-fade absolute inset-0 -z-10" />
      <ul className="pointer-events-auto mx-auto flex h-[60px] max-w-md items-center gap-1 rounded-full bg-[var(--m-bar)] p-1.5 shadow-[0_12px_32px_rgb(0_0_0_/_16%)] backdrop-blur-xl">
        {shown.map((tab) => {
          const active = tab.key === current;
          return (
            <li key={tab.key} className={cellClass(active)}>
              <Link href={tab.href} aria-label={tab.label} aria-current={active ? "page" : undefined} className={itemClass(active)}>
                {body(tab.icon, tab.label, active)}
              </Link>
            </li>
          );
        })}
        <li className={cellClass(inMore)}>
          <button type="button" aria-label="Mais" aria-haspopup="dialog" onClick={() => setOpen(true)} className={itemClass(inMore)}>
            {body(LayoutGrid, "Mais", inMore)}
          </button>
        </li>
      </ul>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl">
          <SheetHeader>
            <SheetTitle>Mais</SheetTitle>
          </SheetHeader>
          <ul className="px-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {rest.map((tab) => (
              <li key={tab.key}>
                <Link
                  href={tab.href}
                  onClick={() => setOpen(false)}
                  aria-current={tab.key === current ? "page" : undefined}
                  className={cn(rowClass, tab.key === current && "text-primary")}
                >
                  <tab.icon className="size-5" /> {tab.label}
                </Link>
              </li>
            ))}
            <li>
              {hasAccount ? (
                <Link href="/dashboard" className={rowClass}>
                  <ArrowLeft className="size-5" /> Voltar ao CRM
                </Link>
              ) : (
                <button type="button" onClick={() => void leave()} className={rowClass}>
                  <LogOut className="size-5" /> Sair
                </button>
              )}
            </li>
          </ul>
        </SheetContent>
      </Sheet>
    </nav>
  );
}
