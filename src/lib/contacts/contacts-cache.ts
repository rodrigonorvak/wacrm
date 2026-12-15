import { createClient } from "@/lib/supabase/client";
import type { Contact, Tag } from "@/types";

/**
 * First page of the contacts list (no search, no tag filter), kept in memory
 * for this tab. Filled when the page loads it, or ahead of time when the
 * pointer rests on "Contatos" in the menu, so the list opens with its rows.
 */

type Supabase = ReturnType<typeof createClient>;

export const CONTACTS_PAGE_SIZE = 25;

export interface ContactWithTags extends Contact {
  tags?: Tag[];
  pipelines?: { id: string; name: string; stage?: string; stageColor?: string | null }[];
}

export type ContactsFirstPage = {
  accountId: string;
  contacts: ContactWithTags[];
  totalCount: number;
  tagsMap: Record<string, Tag>;
  at: number;
};

let firstPage: ContactsFirstPage | null = null;
let inflight: Promise<void> | null = null;

/** Adds each contact's tags and funnels (the list's badges). */
export async function enrichContacts(
  supabase: Supabase,
  contactRows: Contact[],
  tagsMap: Record<string, Tag>,
): Promise<ContactWithTags[]> {
  if (contactRows.length === 0) return [];
  const contactIds = contactRows.map((c) => c.id);
  const [{ data: contactTags }, { data: dealRows }] = await Promise.all([
    supabase.from("contact_tags").select("contact_id, tag_id").in("contact_id", contactIds),
    supabase
      .from("deals")
      .select("contact_id, pipeline:pipelines(id, name), stage:pipeline_stages(name, color)")
      .in("contact_id", contactIds),
  ]);

  const tagsByContact: Record<string, string[]> = {};
  contactTags?.forEach((ct) => {
    (tagsByContact[ct.contact_id] ??= []).push(ct.tag_id);
  });

  const pipelinesByContact: Record<string, NonNullable<ContactWithTags["pipelines"]>> = {};
  for (const row of (dealRows ?? []) as unknown as Array<{
    contact_id: string;
    pipeline: { id: string; name: string } | null;
    stage: { name: string; color: string | null } | null;
  }>) {
    if (!row.pipeline) continue;
    const list = (pipelinesByContact[row.contact_id] ??= []);
    if (!list.some((p) => p.id === row.pipeline!.id)) {
      list.push({ id: row.pipeline.id, name: row.pipeline.name, stage: row.stage?.name, stageColor: row.stage?.color });
    }
  }

  return contactRows.map((c) => ({
    ...c,
    tags: (tagsByContact[c.id] ?? []).map((tid) => tagsMap[tid]).filter(Boolean),
    pipelines: pipelinesByContact[c.id] ?? [],
  }));
}

export function getCachedContactsFirstPage(accountId: string | null | undefined): ContactsFirstPage | null {
  if (!firstPage) return null;
  return !accountId || firstPage.accountId === accountId ? firstPage : null;
}

export function setCachedContactsFirstPage(entry: Omit<ContactsFirstPage, "at">) {
  firstPage = { ...entry, at: Date.now() };
}

/** Loads the first page in the background (menu hover). */
export function prefetchContactsFirstPage(accountId: string) {
  const fresh = getCachedContactsFirstPage(accountId);
  if ((fresh && Date.now() - fresh.at < 30_000) || inflight) return;
  const supabase = createClient();
  inflight = (async () => {
    const [{ data: tags }, { data: rows, count }] = await Promise.all([
      supabase.from("tags").select("*"),
      supabase
        .from("contacts")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(0, CONTACTS_PAGE_SIZE - 1),
    ]);
    if (!rows) return;
    const tagsMap: Record<string, Tag> = {};
    (tags ?? []).forEach((tag) => (tagsMap[tag.id] = tag));
    const contacts = await enrichContacts(supabase, rows as Contact[], tagsMap);
    setCachedContactsFirstPage({ accountId, contacts, totalCount: count ?? 0, tagsMap });
  })()
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
    });
}
