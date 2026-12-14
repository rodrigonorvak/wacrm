import { createClient } from "@/lib/supabase/client";
import { getCachedPipelines, setCachedPipelines } from "@/lib/pipelines/board-cache";
import { prefetchContactsFirstPage } from "@/lib/contacts/contacts-cache";
import { prefetchInbox } from "@/lib/inbox/inbox-cache";
import { prefetchForms } from "@/lib/forms/forms-cache";

/**
 * Warms a page before the click: the route's code is prefetched by the
 * caller, and pages with a client cache get their first data here, so the
 * page opens with its content instead of a loading state.
 */
const warmed = new Map<string, number>();
const FRESH_MS = 30_000;

const dataWarmers: Record<string, (accountId: string) => Promise<void>> = {
  "/pipelines": async (accountId) => {
    if (getCachedPipelines(accountId)) return;
    const { data } = await createClient().from("pipelines").select("*").order("created_at");
    if (data && data.length > 0) setCachedPipelines(accountId, data);
  },
  "/contacts": async (accountId) => prefetchContactsFirstPage(accountId),
  "/inbox": async (accountId) => prefetchInbox(accountId),
  "/forms": async (accountId) => prefetchForms(accountId),
};

export function warmRouteData(href: string, accountId: string | null | undefined) {
  if (!accountId) return;
  const path = href.split("?")[0];
  const warmer = dataWarmers[path];
  if (!warmer) return;
  const last = warmed.get(path) ?? 0;
  if (Date.now() - last < FRESH_MS) return;
  warmed.set(path, Date.now());
  void warmer(accountId).catch(() => warmed.delete(path));
}
