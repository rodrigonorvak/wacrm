import { createClient } from "@/lib/supabase/client";
import type { Deal, DealLabel } from "@/types";

/**
 * Lead page data, fetched ahead of time when the pointer rests on a card in
 * the funnel. Opening the lead then renders the finished page at once, so the
 * card -> lead animation is a single movement with nothing popping in later.
 */

type Supabase = ReturnType<typeof createClient>;

export type LeadContactBundle = {
  notes: unknown[];
  customValues: unknown[];
  tags: unknown[];
  conversation: { id: string } | null;
  messages: unknown[];
};

export type LeadDealResult = { deal: Deal | null; error: string | null };

const FRESH_MS = 60_000;

const deals = new Map<string, { deal: Deal; at: number }>();
const bundles = new Map<string, { bundle: LeadContactBundle; at: number }>();
const inflight = new Map<string, Promise<unknown>>();

const BASE_SELECT =
  "*, contact:contacts(*), stage:pipeline_stages(*), pipeline:pipelines(pipeline_type), assignee:profiles!deals_assigned_to_fkey(*), first_responder:profiles!deals_first_response_by_fkey(full_name)";

export async function fetchLeadDeal(
  supabase: Supabase,
  accountId: string,
  dealId: string,
): Promise<LeadDealResult> {
  // Custom values do not depend on the deal row, so fetch them concurrently.
  const customValuesPromise = supabase
    .from("deal_custom_field_values")
    .select("field_id, value, field:pipeline_custom_fields(field_name, show_on_card)")
    .eq("deal_id", dealId);
  let result = await supabase
    .from("deals")
    .select(`${BASE_SELECT}, deal_label_links(label:deal_labels(*))`)
    .eq("id", dealId)
    .eq("account_id", accountId)
    .maybeSingle();
  // Labels tables may not exist yet (migration 059 pending).
  if (result.error) {
    result = await supabase
      .from("deals")
      .select(BASE_SELECT)
      .eq("id", dealId)
      .eq("account_id", accountId)
      .maybeSingle();
  }
  const { data, error } = result;
  if (error || !data) return { deal: null, error: error?.message ?? null };

  const { deal_label_links: links, ...rest } = data as unknown as Record<string, unknown> & {
    deal_label_links?: { label: DealLabel | null }[];
    first_responder?: unknown;
  };
  const { data: customValueRows, error: customValuesError } = await customValuesPromise;
  if (customValuesError) {
    console.error("Failed to load pipeline custom values:", customValuesError.message);
  }
  const deal = {
    ...rest,
    first_responder: Array.isArray(rest.first_responder) ? rest.first_responder[0] ?? null : rest.first_responder,
    labels: (links ?? []).flatMap((link) => (link.label ? [link.label] : [])),
    custom_values: (customValueRows ?? []).map((row) => {
      const field = Array.isArray(row.field) ? row.field[0] : row.field;
      return {
        field_id: row.field_id,
        value: row.value,
        field: field ? { field_name: field.field_name, show_on_card: field.show_on_card } : undefined,
      };
    }),
  } as unknown as Deal;
  deals.set(dealId, { deal, at: Date.now() });
  return { deal, error: null };
}

export async function fetchLeadContactBundle(supabase: Supabase, contactId: string): Promise<LeadContactBundle> {
  const [notesResult, customValuesResult, tagsResult, conversationResult] = await Promise.all([
    supabase
      .from("contact_notes")
      .select("id, note_text, created_at")
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false }),
    supabase
      .from("contact_custom_values")
      .select("value, custom_field:custom_fields(field_name)")
      .eq("contact_id", contactId),
    supabase.from("contact_tags").select("id, contact_id, tag_id").eq("contact_id", contactId),
    supabase
      .from("conversations")
      .select("id")
      .eq("contact_id", contactId)
      // The lead can talk in more than one channel: show the latest one.
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const conversation = (conversationResult.data as { id: string } | null) ?? null;
  let messages: unknown[] = [];
  if (conversation) {
    const { data: messageRows } = await supabase
      .from("messages")
      .select("id, content_text, sender_type, created_at")
      .eq("conversation_id", conversation.id)
      .order("created_at", { ascending: false })
      .limit(50);
    messages = ((messageRows as unknown[] | null) ?? []).reverse();
  }
  const bundle: LeadContactBundle = {
    notes: (notesResult.data as unknown[] | null) ?? [],
    customValues: (customValuesResult.data as unknown[] | null) ?? [],
    tags: (tagsResult.data as unknown[] | null) ?? [],
    conversation,
    messages,
  };
  bundles.set(contactId, { bundle, at: Date.now() });
  return bundle;
}

/** Warm both caches for a lead; repeated hovers reuse the same request. */
export function prefetchLead(accountId: string, dealId: string, contactId?: string | null) {
  const supabase = createClient();
  const dealFresh = deals.get(dealId);
  if (!(dealFresh && Date.now() - dealFresh.at < FRESH_MS) && !inflight.has(`d:${dealId}`)) {
    const p = fetchLeadDeal(supabase, accountId, dealId).finally(() => inflight.delete(`d:${dealId}`));
    inflight.set(`d:${dealId}`, p);
  }
  if (contactId) {
    const bundleFresh = bundles.get(contactId);
    if (!(bundleFresh && Date.now() - bundleFresh.at < FRESH_MS) && !inflight.has(`c:${contactId}`)) {
      const p = fetchLeadContactBundle(supabase, contactId).finally(() => inflight.delete(`c:${contactId}`));
      inflight.set(`c:${contactId}`, p);
    }
  }
}

export function getPrefetchedDeal(dealId: string): Deal | null {
  const hit = deals.get(dealId);
  return hit && Date.now() - hit.at < FRESH_MS ? hit.deal : null;
}

export function getPrefetchedBundle(contactId: string | null | undefined): LeadContactBundle | null {
  if (!contactId) return null;
  const hit = bundles.get(contactId);
  return hit && Date.now() - hit.at < FRESH_MS ? hit.bundle : null;
}
