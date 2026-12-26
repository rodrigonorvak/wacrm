"use client";

import { CrumbLink, usePageBarSlots } from "@/components/layout/page-bar";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { MobileHeader } from "@/components/layout/mobile-header";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const pageTitles: Record<string, string> = {
  "/dashboard": "dashboard",
  "/inbox": "inbox",
  "/notifications": "notifications",
  "/contacts": "contacts",
  "/pipelines": "pipelines",
  "/calendar": "calendar",
  "/broadcasts": "broadcasts",
  "/automations": "automations",
  "/forms": "forms",
  "/flows": "flows",
  "/monitor": "monitor",
  "/agents": "agents",
  "/more": "more",
  "/settings": "settings",
};

function getPageTitleKey(pathname: string): string {
  if (pageTitles[pathname]) return pageTitles[pathname];
  const match = Object.entries(pageTitles).find(([path]) => pathname.startsWith(path));
  return match ? match[1] : "dashboard";
}

export function Header() {
  const t = useTranslations("Header");
  const pathname = usePathname();
  const key = getPageTitleKey(pathname);
  const title = t(key as string);
  const slots = usePageBarSlots();
  // Inner pages write their own name in the bar; the section leads back.
  const inner = pathname.split("/").filter(Boolean).length > 1;

  return (
    <>
      <MobileHeader title={title} />
      <header className="z-20 flex h-14 shrink-0 items-center gap-4 border-b border-border bg-card px-5 max-lg:hidden">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {inner ? (
            <CrumbLink {...(slots?.section ?? { href: `/${key}`, label: title })} />
          ) : (
            <h1 className="shrink-0 text-sm font-semibold text-foreground">{title}</h1>
          )}
          <div ref={slots?.setStart} className="flex min-w-0 items-center gap-1" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div ref={slots?.setEnd} className="flex items-center gap-2 empty:hidden" />
          <ThemeToggle className="size-9 border-0 bg-transparent shadow-none hover:bg-muted" />
        </div>
      </header>
    </>
  );
}
