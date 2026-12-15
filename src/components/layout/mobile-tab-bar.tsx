"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, GitBranch, LayoutGrid, MessageSquare, Users, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Tab = { href: string; label: string; icon: LucideIcon; match: (path: string) => boolean };

const TABS: Tab[] = [
  { href: "/pipelines", label: "Funil", icon: GitBranch, match: (p) => p.startsWith("/pipelines") },
  { href: "/inbox", label: "Conversas", icon: MessageSquare, match: (p) => p.startsWith("/inbox") },
  { href: "/contacts", label: "Contatos", icon: Users, match: (p) => p.startsWith("/contacts") },
  { href: "/notifications", label: "Avisos", icon: Bell, match: (p) => p.startsWith("/notifications") },
  {
    href: "/more",
    label: "Mais",
    icon: LayoutGrid,
    match: (p) =>
      !["/pipelines", "/inbox", "/contacts", "/notifications"].some((root) => p.startsWith(root)),
  },
];

/** Phone navigation: a real app tab bar (icon + label), hidden on lg+. */
export function MobileTabBar({
  hidden,
  unreadInbox,
  unreadNotifications,
  isSupportSession,
  supportLockedPaths,
}: {
  hidden: boolean;
  unreadInbox: number;
  unreadNotifications: number;
  isSupportSession: boolean;
  supportLockedPaths: Set<string>;
}) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navegação"
      className={cn(
        "mobile-tab-bar fixed inset-x-0 bottom-0 z-50 border-t border-black/[0.06] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden dark:border-white/10 dark:bg-card/95",
        hidden && "hidden",
      )}
    >
      <ul className="mx-auto grid h-[60px] max-w-lg grid-cols-5">
        {TABS.map((tab) => {
          const active = tab.match(pathname);
          const locked = isSupportSession && supportLockedPaths.has(tab.href);
          const count = tab.href === "/inbox" ? unreadInbox : tab.href === "/notifications" ? unreadNotifications : 0;
          const body = (
            <>
              <span
                className={cn(
                  "relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200",
                  active && "bg-primary/12",
                )}
              >
                <tab.icon className={cn("size-[21px] transition-transform duration-200", active && "scale-105")} strokeWidth={active ? 2.3 : 1.8} />
                {count > 0 && !locked && (
                  <span className="absolute -top-1 left-[29px] min-w-[18px] rounded-full bg-primary px-1 text-center text-[10px] leading-[18px] font-bold text-white ring-2 ring-white dark:ring-card">
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              <span className={cn("text-[11px] leading-none", active ? "font-semibold" : "font-medium")}>{tab.label}</span>
            </>
          );
          const className = cn(
            "flex h-full w-full flex-col items-center justify-center gap-1 select-none [-webkit-tap-highlight-color:transparent] active:scale-95 transition-transform",
            active ? "text-primary" : "text-[#6b7280] dark:text-muted-foreground",
            locked && "opacity-40",
          );
          return (
            <li key={tab.href}>
              {locked ? (
                <button type="button" className={className} onClick={() => toast.info("Acesso bloqueado para proteger os dados do cliente")}>
                  {body}
                </button>
              ) : (
                <Link href={tab.href} aria-current={active ? "page" : undefined} className={className}>
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
