"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { warmRouteData } from "@/lib/route-warm";
import { warmRoute } from "@/lib/warm-fetch";

const HOVER_DELAY_MS = 70;

/**
 * Whole-CRM hover prefetch. Resting the pointer on any internal link — or on
 * any control marked `data-warm-href` (tabs, setting sections, cards that
 * navigate with router.push) — loads that screen ahead of the click: its code
 * through the router, and the data it read last time through warm-fetch.
 */
export function HoverWarm() {
  const router = useRouter();
  const pathname = usePathname();
  const { accountId } = useAuth();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastTarget: string | null = null;
    const prefetched = new Set<string>();

    const hrefFrom = (target: EventTarget | null): string | null => {
      if (!(target instanceof Element)) return null;
      const marked = target.closest<HTMLElement>("[data-warm-href]");
      if (marked?.dataset.warmHref) return marked.dataset.warmHref;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return null;
      const href = link.getAttribute("href");
      return href && href.startsWith("/") && !href.startsWith("//") ? href : null;
    };

    const warm = (href: string) => {
      const path = href.split("#")[0];
      if (!path || path === window.location.pathname + window.location.search) return;
      if (!prefetched.has(path)) {
        prefetched.add(path);
        try {
          router.prefetch(path);
        } catch {
          // Prefetch is a hint; a bad href just isn't warmed.
        }
      }
      warmRouteData(path, accountId);
      void warmRoute(path);
    };

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const href = hrefFrom(event.target);
      if (href === lastTarget) return;
      lastTarget = href;
      if (timer) clearTimeout(timer);
      if (!href) return;
      timer = setTimeout(() => warm(href), HOVER_DELAY_MS);
    };
    // Touch and keyboard: warm the moment the finger lands or focus arrives,
    // the click follows a few dozen milliseconds later.
    const onDown = (event: PointerEvent) => {
      const href = hrefFrom(event.target);
      if (href) warm(href);
    };
    const onFocus = (event: FocusEvent) => {
      const href = hrefFrom(event.target);
      if (href) warm(href);
    };

    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("focusin", onFocus);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("focusin", onFocus);
    };
  }, [router, accountId, pathname]);

  return null;
}
