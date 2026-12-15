"use client";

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
  const title = t(getPageTitleKey(usePathname()) as string);

  return (
    <>
      <MobileHeader title={title} />
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 bg-transparent px-8 max-lg:hidden">
        <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        <ThemeToggle />
      </header>
    </>
  );
}
