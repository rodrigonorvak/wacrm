import { createClient } from "@/lib/supabase/client";
import { CONVERSATION_SELECT, normalizeConversations } from "@/lib/inbox/conversations";
import type { Conversation, Tag } from "@/types";

/**
 * Inbox conversation list and tag filters, kept in memory for this tab.
 * Filled by the inbox itself, or ahead of time when the pointer rests on
 * "Caixa de entrada" in the menu, so the list opens with its conversations
 * and refreshes quietly in the background.
 */

type InboxEntry = { accountId: string; conversations: Conversation[]; at: number };

let entry: InboxEntry | null = null;
let tagsEntry: { accountId: string; tags: Tag[] } | null = null;
let inflight: Promise<void> | null = null;

export function getCachedInbox(accountId: string | null | undefined): Conversation[] | null {
  if (!entry) return null;
  return !accountId || entry.accountId === accountId ? entry.conversations : null;
}

export function setCachedInbox(accountId: string | null | undefined, conversations: Conversation[]) {
  if (accountId) entry = { accountId, conversations, at: Date.now() };
}

export function getCachedInboxTags(accountId: string | null | undefined): Tag[] | null {
  if (!tagsEntry) return null;
  return !accountId || tagsEntry.accountId === accountId ? tagsEntry.tags : null;
}

export function setCachedInboxTags(accountId: string | null | undefined, tags: Tag[]) {
  if (accountId) tagsEntry = { accountId, tags };
}

export function prefetchInbox(accountId: string) {
  if ((entry && entry.accountId === accountId && Date.now() - entry.at < 30_000) || inflight) return;
  const supabase = createClient();
  inflight = (async () => {
    const [{ data }, { data: tags }] = await Promise.all([
      supabase.from("conversations").select(CONVERSATION_SELECT).order("last_message_at", { ascending: false }),
      supabase.from("tags").select("*").order("name"),
    ]);
    if (data) setCachedInbox(accountId, normalizeConversations(data));
    if (tags) setCachedInboxTags(accountId, tags as Tag[]);
  })()
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
    });
}
