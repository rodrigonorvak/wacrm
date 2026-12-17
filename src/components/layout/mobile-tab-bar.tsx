"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GitBranch, House, LayoutGrid, MessageSquare, Users, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Tab = { href: string; label: string; icon: LucideIcon };

const TABS: Tab[] = [
  { href: "/dashboard", label: "Início", icon: House },
  { href: "/pipelines", label: "Funil", icon: GitBranch },
  { href: "/inbox", label: "Conversas", icon: MessageSquare },
  { href: "/contacts", label: "Contatos", icon: Users },
  { href: "/more", label: "Mais", icon: LayoutGrid },
];

/** Screens reached from the tab bar; every other one belongs to "Mais". */
function activeTab(pathname: string): string {
  return TABS.find((tab) => pathname.startsWith(tab.href))?.href ?? "/more";
}

/** Phone navigation: floating pill, the open tab grows and shows its name. */
export function MobileTabBar({
  hidden,
  unreadInbox,
  isSupportSession,
  supportLockedPaths,
}: {
  hidden: boolean;
  unreadInbox: number;
  isSupportSession: boolean;
  supportLockedPaths: Set<string>;
}) {
  const pathname = usePathname();
  const current = activeTab(pathname);
  return (
    <nav
      aria-label="Navegação"
      data-hidden={hidden || undefined}
      inert={hidden}
      className={cn(
        "mobile-tab-bar pointer-events-none fixed inset-x-0 bottom-0 z-50 px-4 pt-8 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden",
      )}
    >
      <span aria-hidden="true" className="m-bar-fade absolute inset-0 -z-10" />
      <ul className="mobile-tab-pill pointer-events-auto mx-auto flex h-[60px] max-w-md items-center gap-1 rounded-full bg-[var(--m-bar)] p-1.5 shadow-[0_12px_32px_rgb(0_0_0_/_16%)] backdrop-blur-xl">
        {TABS.map((tab) => {
          const active = tab.href === current;
          const locked = isSupportSession && supportLockedPaths.has(tab.href);
          const count = tab.href === "/inbox" ? unreadInbox : 0;
          const body = (
            <>
              <tab.icon className="size-[21px] shrink-0" strokeWidth={1.9} />
              <span
                className={cn(
                  "overflow-hidden text-[14px] font-semibold whitespace-nowrap transition-[max-width,opacity,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  active ? "ml-1.5 max-w-24 opacity-100" : "ml-0 max-w-0 opacity-0",
                )}
              >
                {tab.label}
              </span>
              {count > 0 && !locked && (
                <span
                  aria-label={`${count} não lidas`}
                  className={cn(
                    "absolute -top-0.5 right-0 min-w-[19px] rounded-full px-1 text-center text-[10.5px] leading-[19px] font-bold",
                    active ? "bg-white text-[#c90067]" : "bg-primary text-white",
                  )}
                >
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </>
          );
          const className = cn(
            "relative flex h-[48px] w-full items-center justify-center rounded-full transition-[background-color,color,transform] duration-300 select-none active:scale-95 [-webkit-tap-highlight-color:transparent]",
            active ? "bg-primary px-2.5 text-white" : "bg-[var(--m-bar-item)] text-[var(--m-bar-icon)]",
            locked && "opacity-40",
          );
          return (
            <li
              key={tab.href}
              className={cn(
                "min-w-0 transition-[flex-grow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                active ? "grow-[2.7] basis-0" : "grow basis-0",
              )}
            >
              {locked ? (
                <button type="button" aria-label={tab.label} className={className} onClick={() => toast.info("Acesso bloqueado para proteger os dados do cliente")}>
                  {body}
                </button>
              ) : (
                <Link href={tab.href} aria-label={tab.label} aria-current={active ? "page" : undefined} className={className}>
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
