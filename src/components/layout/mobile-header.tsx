"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Bell, MoreVertical, Moon, Sun } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useTranslations } from "next-intl";
import { resolveSection } from "@/components/settings/settings-sections";
import { useAuth } from "@/hooks/use-auth";
import { useGlassTheme } from "@/hooks/use-glass-theme";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import { cn } from "@/lib/utils";

/** The lead page listens for this to open its list of actions. */
export const OPEN_LEAD_ACTIONS_EVENT = "crm:open-lead-actions";

export const roundButton =
  "relative flex size-12 shrink-0 items-center justify-center rounded-full bg-[var(--m-round)] text-foreground transition-transform active:scale-95 [-webkit-tap-highlight-color:transparent]";

export function useDarkMode() {
  const { accountId } = useAuth();
  const { state, update } = useGlassTheme(accountId);
  const dark = state.installed && state.active;
  const toggle = () => {
    const root = document.documentElement;
    root.classList.add("crm-theme-switching");
    update({ installed: true, active: !dark });
    window.setTimeout(() => root.classList.remove("crm-theme-switching"), 400);
  };
  return { dark, toggle };
}

/** Phone top bar: big title and round buttons; inner screens get a back arrow. */
export function MobileHeader({ title }: { title: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile } = useAuth();
  const { dark, toggle } = useDarkMode();
  const unread = useUnreadNotifications();

  const depth = pathname.split("/").filter(Boolean).length;
  const settingsTab = pathname === "/settings" ? searchParams.get("tab") : null;
  const tSections = useTranslations("Settings.sections");
  const section = resolveSection(settingsTab);
  const screenTitle = settingsTab && section !== "overview" ? tSections(section) : title;
  const isHome = pathname === "/dashboard";
  const isLead = /^\/pipelines\/[^/]+/.test(pathname);
  const inTabBar = ["/dashboard", "/pipelines", "/inbox", "/contacts", "/more"].includes(pathname);
  const showBack = !inTabBar;
  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push(depth > 1 ? `/${pathname.split("/")[1]}` : settingsTab ? "/settings" : "/more");
  };

  const name = profile?.full_name || profile?.email || "Usuário";
  const bell = (
    <Link href="/notifications" aria-label={unread > 0 ? `Avisos: ${unread} não lidos` : "Avisos"} className={roundButton}>
      <Bell className="size-[21px]" strokeWidth={1.8} />
      {unread > 0 && <span className="absolute top-2.5 right-3 size-2.5 rounded-full bg-primary ring-2 ring-[var(--m-round)]" />}
    </Link>
  );
  const theme = (
    <button type="button" onClick={toggle} aria-label={dark ? "Mudar para o modo claro" : "Mudar para o modo escuro"} className={roundButton}>
      {dark ? <Sun className="size-[21px]" strokeWidth={1.8} /> : <Moon className="size-[21px]" strokeWidth={1.8} />}
    </button>
  );

  return (
    <header className="flex shrink-0 items-center justify-between gap-2.5 px-4 pt-[calc(10px+env(safe-area-inset-top))] pb-3 sm:px-6 lg:hidden">
      {isHome ? (
        <>
          <Link href="/settings?tab=profile" aria-label="Meu perfil" className="rounded-full active:scale-95">
            <Avatar className="size-12">
              {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt={name} /> : null}
              <AvatarFallback className="bg-primary text-base font-semibold text-white">{name.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
          </Link>
          <div className="flex items-center gap-2">
            {theme}
            {bell}
          </div>
        </>
      ) : showBack ? (
        <>
          <button type="button" onClick={goBack} aria-label="Voltar" className={roundButton}>
            <ArrowLeft className="size-[21px]" strokeWidth={1.9} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-center text-[19px] font-semibold tracking-tight text-foreground">
            {isLead ? "Detalhes do lead" : screenTitle}
          </h1>
          {isLead ? (
            <button
              type="button"
              aria-label="Ações do lead"
              onClick={() => window.dispatchEvent(new Event(OPEN_LEAD_ACTIONS_EVENT))}
              className={roundButton}
            >
              <MoreVertical className="size-[21px]" strokeWidth={1.9} />
            </button>
          ) : pathname === "/notifications" ? (
            theme
          ) : (
            bell
          )}
        </>
      ) : (
        <>
          <h1 className={cn("min-w-0 truncate text-[28px] leading-tight font-semibold tracking-tight text-foreground")}>{title}</h1>
          <div className="flex items-center gap-2">
            {theme}
            {bell}
          </div>
        </>
      )}
    </header>
  );
}
