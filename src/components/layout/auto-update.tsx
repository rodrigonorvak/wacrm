"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const CHECK_EVERY = 5 * 60_000;
const RELOADED_FOR = "crm.reloaded-for";

/**
 * Moves an open tab to the newest release. It asks for the version now and
 * then, and reloads only when the person changes page, so nothing being
 * written is lost.
 */
export function AutoUpdate() {
  const pathname = usePathname();
  const newer = useRef<string | null>(null);
  const lastPath = useRef(pathname);

  useEffect(() => {
    const running = process.env.NEXT_PUBLIC_APP_VERSION;
    if (!running) return;
    let checkedAt = 0;
    const check = async () => {
      if (document.hidden || Date.now() - checkedAt < CHECK_EVERY) return;
      checkedAt = Date.now();
      const response = await fetch("/api/version", { cache: "no-store" }).catch(() => null);
      const version = response?.ok ? (await response.json().catch(() => null))?.version : null;
      newer.current = version && version !== running ? version : null;
    };
    void check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    // Once per release: a cached page must not turn this into a loop.
    if (!newer.current || sessionStorage.getItem(RELOADED_FOR) === newer.current) return;
    sessionStorage.setItem(RELOADED_FOR, newer.current);
    window.location.reload();
  }, [pathname]);

  return null;
}
