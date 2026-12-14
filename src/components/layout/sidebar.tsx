"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { warmRouteData } from "@/lib/route-warm";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import {
  Bell,
  Activity,
  Bot,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Crown,
  GitBranch,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Radio,
  Settings,
  Shield,
  User,
  UserCog,
  Users,
  UsersRound,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Amber: scarce, immutable, "the boss" — gets visual emphasis.
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Primary-tinted: significant but not as scarce as owner.
    className:
      "border-primary/40 bg-primary/10 text-primary",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral slate: the operational default.
    className:
      "border-border bg-muted text-foreground",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Muted slate: read-only role; visually quieter than agent.
    className:
      "border-border bg-card text-muted-foreground",
  },
};
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  href: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  feature?: PlatformFeatureKey;
  /**
   * When true, the nav row renders a small "Beta" chip after the label.
   * Purely informational — doesn't affect routing or access.
   */
  beta?: boolean;
  /** Section heading shown above the first item of each group. */
  section?: string;
  /** Shows a pulsing "Ao vivo" chip after the label. */
  live?: boolean;
}

const navItems: NavItem[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
  { href: "/calendar", labelKey: "calendar", icon: CalendarDays },
  { href: "/notifications", labelKey: "notifications", icon: Bell },
  { href: "/inbox", labelKey: "inbox", icon: MessageSquare, section: "Atendimento" },
  { href: "/contacts", labelKey: "contacts", icon: Users, section: "Atendimento" },
  { href: "/monitor", labelKey: "aiMonitor", icon: Activity, section: "Atendimento", live: true },
  { href: "/agents", labelKey: "aiAgents", icon: Bot, feature: "agents", section: "Atendimento" },
  { href: "/pipelines", labelKey: "pipelines", icon: GitBranch, section: "Vendas" },
  { href: "/broadcasts", labelKey: "broadcasts", icon: Radio, feature: "broadcasts", section: "Marketing" },
  { href: "/forms", labelKey: "forms", icon: ClipboardList, section: "Marketing" },
  { href: "/automations", labelKey: "automations", icon: Zap, feature: "automations", section: "Marketing" },
  { href: "/flows", labelKey: "flows", icon: Workflow, feature: "flows", beta: true, section: "Marketing" },
];

const bottomNavItems = [
  { href: "/settings", labelKey: "settings", icon: Settings },
];

const mobileNavItems = navItems.filter((item) =>
  ["/dashboard", "/inbox", "/notifications", "/pipelines", "/calendar"].includes(item.href),
);

interface SidebarProps {
  /** Controlled on mobile by the Header's hamburger button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
  hideMobileNav?: boolean;
}

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { usePlatformFeatureAccess } from "@/components/platform/feature-access-provider";
import type { PlatformFeatureKey } from "@/lib/platform-features";

export function Sidebar({
  open = false,
  onClose,
  hideMobileNav = false,
}: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, profileLoading, account, accountRole, signOut, isSupportSession, supportSession } = useAuth();
  const { features, loading: featuresLoading } = usePlatformFeatureAccess();
  const totalUnread = useTotalUnread();
  const unreadNotifications = useUnreadNotifications();
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();
  const { accountId } = useAuth();
  const warmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warmedHrefs = useRef(new Set<string>());

  // Resting the pointer on a menu item loads that page ahead of the click:
  // its code, and the first data for pages that keep a client cache.
  const warmFromEvent = (event: React.SyntheticEvent) => {
    const link = (event.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
    const href = link?.getAttribute("href");
    if (!href || !href.startsWith("/") || href === pathname) return;
    if (warmTimer.current) clearTimeout(warmTimer.current);
    warmTimer.current = setTimeout(() => {
      if (!warmedHrefs.current.has(href)) {
        warmedHrefs.current.add(href);
        router.prefetch(href);
      }
      warmRouteData(href, accountId);
    }, 80);
  };
  const [campaignsOpen, setCampaignsOpen] = useState(false);
  // Optimistic highlight while the next route compiles / middleware runs.
  // Without this the sidebar feels frozen until the destination paints.
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const onCampaignsRoute = pathname.startsWith("/broadcasts");
  const emailActive = pathname.startsWith("/broadcasts/email");
  const settingsActive =
    pathname === "/settings" || pathname.startsWith("/settings/");
  // Only surface the account-name strip when it actually carries
  // information. A solo user's personal account is named after them
  // (the 017 signup trigger seeds it from `full_name`), so showing it
  // here would just duplicate the user name in the footer below. Once
  // the account is renamed or the user joins a shared account, the
  // name diverges and the strip becomes meaningful — that's the signal
  // we gate on. Wait for the profile fetch to settle first, otherwise
  // the strip flashes in once the row resolves (a layout jump).
  const showAccountStrip =
    !profileLoading &&
    !!account?.name &&
    account.name !== profile?.full_name;
  const supportLockedPaths = new Set([
    "/dashboard",
    "/inbox",
    "/notifications",
    "/contacts",
    "/pipelines",
    "/calendar",
    "/broadcasts",
    "/flows",
    "/agents",
  ]);

  useEffect(() => {
    if (onCampaignsRoute) setCampaignsOpen(true);
  }, [onCampaignsRoute]);

  // Close the drawer when route changes — users opened it to navigate,
  // so once they pick a destination the drawer should get out of the way.
  useEffect(() => {
    setPendingHref(null);
    onClose?.();
    // Only pathname drives this — onClose identity doesn't need to re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open on
  // mobile. No-ops on desktop because the sidebar isn't positioned there.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop — only exists on mobile and only when open. Clicking
          it closes the drawer. Hidden from lg+ since the sidebar is
          part of the main flex row there. */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-background/70 lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <nav
        onPointerOver={warmFromEvent}
        onTouchStart={warmFromEvent}
        aria-label="Primary mobile"
        className={cn(
          "crm-sidebar fixed inset-x-0 bottom-0 z-50 flex h-16 items-center justify-around px-2 pb-[env(safe-area-inset-bottom)] text-white shadow-[0_-4px_20px_rgb(0_0_0_/_20%)] lg:hidden",
          hideMobileNav && "max-lg:hidden",
        )}
      >
        {mobileNavItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const badge =
            item.href === "/notifications" && unreadNotifications > 0;
          const supportLocked = isSupportSession && supportLockedPaths.has(item.href);
          const itemClassName = cn(
            "relative flex h-11 w-14 items-center justify-center rounded-2xl transition-colors",
            active
              ? "crm-mobile-tab-active bg-white text-[#e10073] shadow-[0_4px_14px_rgb(0_0_0_/_25%)]"
              : "text-white/75 active:bg-white/10",
            supportLocked && "text-white/40",
          );
          const itemBody = (
            <>
              <item.icon className="h-5 w-5" />
              {supportLocked && <LockKeyhole className="absolute -right-0.5 bottom-0.5 size-3.5 rounded-full bg-[#1c2340] p-0.5" />}
              {badge && !supportLocked && (
                <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-white ring-2 ring-[#e10073]" />
              )}
            </>
          );
          if (supportLocked) {
            return (
              <button
                key={item.href}
                type="button"
                aria-label={`${t(item.labelKey as string)} — dados protegidos`}
                aria-disabled="true"
                onClick={() => toast.info("Acesso bloqueado para proteger os dados do cliente")}
                className={itemClassName}
              >
                {itemBody}
              </button>
            );
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={t(item.labelKey as string)}
              aria-current={active ? "page" : undefined}
              className={itemClassName}
            >
              {itemBody}
            </Link>
          );
        })}
        <Link
            href="/settings"
            aria-label={t("settings")}
            aria-current={settingsActive ? "page" : undefined}
            className={cn(
              "flex h-11 w-14 items-center justify-center rounded-2xl transition-colors",
              settingsActive
                ? "crm-mobile-tab-active bg-white text-[#e10073] shadow-[0_4px_14px_rgb(0_0_0_/_25%)]"
                : "text-white/75 active:bg-white/10",
            )}
          >
            <MoreHorizontal className="h-5 w-5" />
        </Link>
      </nav>

      <aside
        onPointerOver={warmFromEvent}
        onFocus={warmFromEvent}
        className={cn(
          // Mobile: fixed drawer that slides in from the left.
          "crm-sidebar fixed inset-y-0 left-0 z-40 flex h-full flex-col text-white",
          "transition-none",
          open ? "translate-x-0" : "-translate-x-full",
          // Desktop: static, always visible — reset all the mobile framing.
          // translate-none: a transformed ancestor would break the
          // fixed-attachment wallpaper used by the glass-theme active pill.
          "lg:static lg:z-0 lg:translate-none lg:transition-none",
          collapsed ? "lg:w-20" : "lg:w-60",
        )}
        aria-label="Primary"
      >
        {/* Logo row. On mobile we put a close button here; on desktop the
            close button is hidden since the sidebar is always-visible. */}
        <div className={cn("relative flex h-14 shrink-0 items-center border-b border-white/10", collapsed ? "justify-center" : "justify-between px-4")}>
          <Link href="/dashboard" className="flex min-w-0 items-center justify-center">
            <Image
              unoptimized
              width={150}
              height={36}
              src={collapsed ? "https://agencia.malybo.com.br/wp-content/uploads/2026/09/Design-sem-nome-4.png" : account?.logo_url || "https://agencia.malybo.com.br/wp-content/uploads/2026/09/LOGO-CRM.png"}
              alt={collapsed ? t("title") : account?.name || t("title")}
              className={collapsed ? "h-8 w-8 object-contain" : "h-8 w-auto max-w-[150px] object-contain"}
            />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Abrir barra lateral" : "Fechar barra lateral"}
            className={cn("flex h-9 w-9 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white", collapsed ? "absolute right-1" : "", "hidden lg:flex")}
          >
            <span className="text-lg leading-none">{collapsed ? "›" : "‹"}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex h-9 w-9 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main navigation */}
        <nav className={cn("flex-1 overflow-y-auto py-4", collapsed ? "lg:px-0" : "lg:px-0")}>
          <ul className="flex flex-col gap-1">
            {navItems.map((item, index) => {
              const sectionStart =
                item.section && item.section !== navItems[index - 1]?.section
                  ? item.section
                  : null;
              const sectionHeading = sectionStart ? (
                <li
                  aria-hidden="true"
                  className={cn(
                    "crm-sidebar-section mt-3 px-6 pb-0.5 text-[10px] font-bold tracking-[0.14em] uppercase text-white/55",
                    collapsed && "lg:mx-auto lg:mt-2 lg:h-px lg:w-8 lg:overflow-hidden lg:bg-white/20 lg:p-0 lg:text-transparent",
                  )}
                >
                  {sectionStart}
                </li>
              ) : null;
              const isActive = pendingHref
                ? pendingHref === item.href
                : pathname === item.href ||
                  (item.href !== "/dashboard" && pathname.startsWith(item.href));

              const showUnreadDot =
                item.href === "/inbox" && totalUnread > 0 && !isActive;

              // Unlike the inbox dot, the notifications count stays visible
              // even while the page is active — it reflects unread state
              // (cleared by marking notifications read), not "currently
              // viewing this section".
              const showNotificationBadge =
                item.href === "/notifications" && unreadNotifications > 0;

              const isFeatureLocked = Boolean(
                item.feature && (featuresLoading || !features[item.feature]),
              );
              const isSupportLocked = isSupportSession && supportLockedPaths.has(item.href);
              const isNavLocked = isFeatureLocked || isSupportLocked;
              const linkClassName = cn(
                "crm-sidebar-item flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-none lg:py-2",
                collapsed ? "lg:mx-auto lg:w-14 lg:justify-center lg:px-0" : "",
                isActive
                  ? cn("crm-sidebar-item-active", item.href === "/settings" && "crm-sidebar-item-gray")
                  : "text-white/70 hover:bg-white/10 hover:text-white",
                isNavLocked && "text-white/45 hover:bg-white/5 hover:text-white/60",
              );
              const navContent = (
                <>
                  <item.icon className="h-4 w-4" />
                  <span className={cn("flex-1 text-left", collapsed ? "lg:hidden" : "")}>{t(item.labelKey as string)}</span>
                  {isNavLocked ? (
                    <LockKeyhole className={cn("size-3.5 shrink-0", collapsed ? "lg:hidden" : "")} />
                  ) : item.beta && !collapsed ? (
                    <span
                      aria-label={t("beta")}
                      className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300"
                    >
                      {t("beta")}
                    </span>
                  ) : item.live && !collapsed ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-emerald-700 uppercase">
                      <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
                      Ao vivo
                    </span>
                  ) : null}
                  {showUnreadDot && !collapsed && (
                    <span
                      aria-label={t("unreadConversations", { count: totalUnread })}
                      className="inline-flex h-2 w-2 rounded-full bg-primary"
                    />
                  )}
                  {showNotificationBadge && !collapsed && (
                    <span
                      aria-label={t("unreadNotifications", { count: unreadNotifications })}
                      className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
                    >
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </span>
                  )}
                </>
              );

              if (item.href === "/broadcasts" && !isNavLocked) {
                const subItems = [
                  { key: "email", label: t("campaignsEmail"), href: "/broadcasts/email" },
                  { key: "sms", label: t("campaignsSms"), href: null },
                  { key: "whatsapp", label: t("campaignsWhatsapp"), href: "/broadcasts" },
                ];
                return (
                <Fragment key={item.href}>
                {sectionHeading}
                  <li>
                    <button
                      type="button"
                      aria-expanded={campaignsOpen}
                      onClick={() => {
                        if (collapsed) {
                          setCollapsed(false);
                          setCampaignsOpen(true);
                          return;
                        }
                        setCampaignsOpen((value) => !value);
                      }}
                      className={cn(linkClassName, "w-full", onCampaignsRoute && "text-white")}
                    >
                      <item.icon className="h-4 w-4" />
                      <span className={cn("flex-1 text-left", collapsed ? "lg:hidden" : "")}>{t(item.labelKey as string)}</span>
                      <ChevronDown
                        className={cn("size-3.5 shrink-0 transition-transform", campaignsOpen && "rotate-180", collapsed ? "lg:hidden" : "")}
                      />
                    </button>
                    {campaignsOpen && !collapsed && (
                      <ul className="mt-1 flex flex-col gap-0.5">
                        {subItems.map((sub) => (
                          <li key={sub.key}>
                            {sub.href ? (
                              <Link
                                href={sub.href}
                                className={cn(
                                  "flex items-center gap-3 py-2 pl-10 pr-3 text-sm transition-none",
                                  (sub.key === "email" && emailActive) ||
                                    (sub.key === "whatsapp" && onCampaignsRoute && !emailActive)
                                    ? "font-semibold text-white"
                                    : "text-white/65 hover:bg-white/10 hover:text-white",
                                )}
                              >
                                {sub.label}
                              </Link>
                            ) : (
                              <span
                                aria-disabled="true"
                                className="flex items-center justify-between gap-2 py-2 pl-10 pr-3 text-sm text-white/40"
                              >
                                {sub.label}
                                <span className="rounded-full border border-white/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider">
                                  {t("comingSoon")}
                                </span>
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                </Fragment>
                );
              }

              return (
                <Fragment key={item.href}>
                {sectionHeading}
                <li>
                  {isNavLocked ? (
                    <button
                      type="button"
                      title={isSupportLocked ? "Acesso bloqueado para proteger os dados do cliente" : "Essa função ainda não foi liberada ou está em manutenção"}
                      onClick={() =>
                        toast.info(isSupportLocked
                          ? "Acesso bloqueado para proteger os dados do cliente"
                          : "Essa função ainda não foi liberada ou está em manutenção")
                      }
                      className={linkClassName}
                    >
                      {navContent}
                    </button>
                  ) : (
                    <Link
                      href={item.href}
                      prefetch
                      onClick={() => setPendingHref(item.href)}
                      className={linkClassName}
                    >
                      {navContent}
                    </Link>
                  )}
                </li>
                </Fragment>
              );
            })}
          </ul>

          <div className="my-4 border-t border-white/10" />

          <ul className="flex flex-col gap-1">
            {bottomNavItems.map((item) => {
              const isActive = pendingHref
                ? pendingHref === item.href
                : pathname.startsWith(item.href);
              const supportLocked = isSupportSession;
              return (
                <li key={item.href}>
                  {supportLocked ? (
                    <button
                      type="button"
                      aria-disabled="true"
                      onClick={() => toast.info("Configurações estão bloqueadas durante este acesso restrito")}
                      className={cn(
                        "crm-sidebar-item flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm font-medium text-white/45 transition-none hover:bg-white/5 lg:py-2",
                        collapsed ? "lg:mx-auto lg:w-14 lg:justify-center lg:px-0" : "",
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      <span className={cn("flex-1", collapsed ? "lg:hidden" : "")}>{t(item.labelKey as string)}</span>
                      <LockKeyhole className={cn("size-3.5", collapsed ? "lg:hidden" : "")} />
                    </button>
                  ) : (
                    <Link
                      href={item.href}
                      prefetch
                      onClick={() => setPendingHref(item.href)}
                      className={cn(
                        "crm-sidebar-item flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-none lg:py-2",
                        collapsed ? "lg:mx-auto lg:w-14 lg:justify-center lg:px-0" : "",
                        isActive
                          ? cn("crm-sidebar-item-active", item.href === "/settings" && "crm-sidebar-item-gray")
                          : "text-white/70 hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      <span className={collapsed ? "lg:hidden" : ""}>{t(item.labelKey as string)}</span>
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        {/* User section */}
        <div className={cn("shrink-0 border-t border-white/10 p-3", collapsed ? "lg:p-2" : "")}>
          {isSupportSession && supportSession && (
            <div className="mb-2 space-y-2 rounded-lg border border-amber-300/30 bg-amber-300/10 p-2 text-xs">
              <p className="flex items-center gap-1.5 font-medium text-amber-100">
                <LockKeyhole className="size-3.5 shrink-0" />
                Acesso restrito: {supportSession.accountName}
              </p>
              <button
                type="button"
                onClick={async () => {
                  const response = await fetch("/api/platform-admin/support-session", { method: "DELETE" });
                  if (!response.ok) {
                    toast.error("Não foi possível encerrar o acesso à conta");
                    return;
                  }
                  window.location.assign("/admin");
                }}
                className="w-full rounded-md bg-white/10 px-2 py-1.5 text-left text-white hover:bg-white/20"
              >
                Encerrar acesso
              </button>
            </div>
          )}
          {/* Account name display — surfaced only when the account
              name differs from the user's own name (see
              `showAccountStrip`). For a default solo account the two
              match, so we hide it to avoid duplicating the user name
              below; for renamed or shared accounts it tells the user
              which account they're acting in. */}
          {showAccountStrip && account?.name && !collapsed ? (
            <div className="mb-2 flex items-center gap-2 px-3 text-xs text-white/70">
              <UsersRound className="size-3.5 shrink-0" />
              {/* `title=` exposes the full name on hover when it
                  gets truncated (long account names + narrow
                  sidebars). Cheap a11y win. */}
              <span className="truncate" title={account.name}>
                {account.name}
              </span>
              {accountRole ? (
                // Always render the chip — owners used to be
                // invisible here, which made them indistinguishable
                // from admins at a glance. Now everyone sees their
                // role (with a colour cue) regardless of tier.
                (() => {
                  const meta = ROLE_CHIP[accountRole];
                  const Icon = meta.icon;
                  return (
                    <span
                      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${meta.className}`}
                    >
                      <Icon className="size-3" />
                      {t(meta.labelKey as string)}
                    </span>
                  );
                })()
              ) : null}
            </div>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/10 focus:bg-white/10 focus:outline-none data-popup-open:bg-white/10">
              <Avatar className="size-8 shrink-0">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={profile.full_name ?? t("defaultAvatar")}
                  />
                ) : null}
                <AvatarFallback className="bg-white/15 text-sm font-medium text-white">
                  {profile?.full_name?.charAt(0)?.toUpperCase() ??
                    profile?.email?.charAt(0)?.toUpperCase() ??
                    "U"}
                </AvatarFallback>
              </Avatar>
              <div className={cn("min-w-0 flex-1", collapsed ? "lg:hidden" : "")}>
                <p className="truncate text-sm font-medium text-white">
                  {profile?.full_name ?? t("defaultUser")}
                </p>
                <p className="truncate text-xs text-white/60">
                  {profile?.email ?? ""}
                </p>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              sideOffset={6}
              className="min-w-56 bg-popover text-popover-foreground ring-border"
            >
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=profile"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <User className="size-4" />
                {t("menuProfile")}
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=whatsapp"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <Settings className="size-4" />
                {t("menuSettings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                onClick={signOut}
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <LogOut className="size-4" />
                {t("menuSignOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
    </>
  );
}
