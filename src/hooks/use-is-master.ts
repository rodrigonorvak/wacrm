"use client";

import { useEffect, useState } from "react";

let cached: boolean | null = null;
let pending: Promise<boolean> | null = null;

function load(): Promise<boolean> {
  pending ??= fetch("/api/platform-admin/me", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : { isSuperAdmin: false }))
    .then((data: { isSuperAdmin?: boolean }) => {
      cached = data.isSuperAdmin === true;
      return cached;
    })
    .catch(() => false);
  return pending;
}

/** True only for the platform's master (super admin) user. */
export function useIsMaster(): boolean {
  const [isMaster, setIsMaster] = useState(cached ?? false);
  useEffect(() => {
    if (cached !== null) return;
    let alive = true;
    void load().then((value) => {
      if (alive) setIsMaster(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return isMaster;
}
