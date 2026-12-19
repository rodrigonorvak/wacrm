/** Where a support access starts: the connections of the company. */
export const SUPPORT_HOME = "/settings?tab=plugins";

/**
 * Screens the platform owner can open inside a company. Everything else stays
 * closed, including screens created later.
 */
export function isSupportRoute(pathname: string): boolean {
  return (
    pathname === "/settings" ||
    pathname === "/automations" ||
    pathname === "/automations/new" ||
    /^\/automations\/[^/]+\/edit$/.test(pathname)
  );
}

export function minutesLeft(expiresAt: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60_000));
}
