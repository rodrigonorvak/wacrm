/** Whether what the person did starts a flow, and how closely it was asked for. */
import { matchesCommentWords, words } from "./comment-trigger";
import type {
  AdTriggerConfig, FlowTrigger, KeywordMatch, KeywordRule, KeywordTriggerConfig, ParsedInbound,
  RefLinkTriggerConfig, StoryReplyTriggerConfig, InstagramCommentTriggerConfig,
} from "./types";

const flat = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Punctuation around the words does not count; a lone emoji still does. */
const same = (text: string) => words(text).join(" ") || flat(text);

/** `said` has the words of `wanted` together and in order. */
const hasWords = (said: string[], wanted: string[]) =>
  wanted.length > 0 && said.some((_, start) => wanted.every((word, i) => said[start + i] === word));

function matchesRule(text: string, keywords: string[], match: KeywordMatch): boolean {
  const filled = keywords.filter((word) => word.trim());
  if (match === "excludes") return !filled.some((word) => flat(text).includes(flat(word)));
  return filled.some((word) => {
    if (match === "word") return hasWords(words(text), words(word));
    if (match === "starts") return flat(text).startsWith(flat(word));
    return match === "exact" ? same(text) === same(word) : flat(text).includes(flat(word));
  });
}

/**
 * Case-insensitive keyword matching for entry triggers. "contains" and "exact"
 * on their own compare accents too, as they always did for WhatsApp; the
 * Instagram and the newer ways to compare ignore accents.
 */
export function matchesKeywordTrigger(text: string, cfg: KeywordTriggerConfig, loose = false): boolean {
  if (!text || cfg.mode === "intent") return false;
  const match = cfg.match_type ?? "contains";
  const first = loose || (match !== "contains" && match !== "exact")
    ? matchesRule(text, cfg.keywords ?? [], match)
    : (cfg.keywords ?? []).some((raw) => {
        if (!raw) return false;
        const said = cfg.case_sensitive ? text : text.toLowerCase();
        const wanted = cfg.case_sensitive ? raw : raw.toLowerCase();
        return match === "exact" ? said === wanted : said.includes(wanted);
      });
  // A rule that only refuses needs some word to refuse.
  if (!first || !cfg.keywords?.some((word) => word?.trim())) return false;
  return (cfg.rules ?? [])
    .filter((rule: KeywordRule) => rule.keywords.some((word) => word.trim()))
    .every((rule) => matchesRule(text, rule.keywords, rule.match_type));
}

/**
 * The strings an inbound message offers to a flow's *entry* trigger.
 *
 * Typed text offers itself. A button / list tap offers two: the visible
 * title — what the customer would have typed had the button not been
 * there — and the stable reply_id, because the automation engine's
 * `interactive_reply` trigger routes on the id, so an author moving a
 * menu into a flow reaches for the same value.
 *
 * Matching the id does mean a keyword that happens to be a substring of
 * an id can fire (ids are author-controlled slugs, defaulting to
 * `btn_1`). That is the same substring semantic keyword triggers
 * already have for typed text, and the alternative — ignoring the id —
 * silently breaks the author who keyed on it.
 */
export function entryTriggerTexts(message: ParsedInbound): string[] {
  if (message.kind === "text") return [message.text];
  return [...new Set([message.reply_title, message.reply_id])].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
}

/**
 * 0 = does not start. Otherwise the more specific trigger has the higher
 * number, so "this story" wins over "any message" of an older flow.
 */
export function triggerRank(
  { type, config }: Pick<FlowTrigger, "type" | "config">,
  message: ParsedInbound,
  isFirstInbound: boolean,
  loose = false,
): number {
  const { referral } = message;
  if (type === "instagram_ref_link") {
    const { ref } = config as Partial<RefLinkTriggerConfig>;
    return ref && referral?.source !== "ADS" && referral?.ref === ref ? 5 : 0;
  }
  if (type === "instagram_ad") {
    const { ads, ad_ids = [] } = config as Partial<AdTriggerConfig>;
    if (referral?.source !== "ADS") return 0;
    if (ads !== "chosen") return 4;
    return referral.ad_id && ad_ids.includes(referral.ad_id) ? 5 : 0;
  }
  // Only opened the conversation: nothing was written yet.
  if (message.kind === "text" && message.opened) return 0;
  // A tap used to be rejected outright here, on the reasoning that
  // interactive replies are responses to existing prompts. That holds
  // only while a prompt is outstanding — and this function runs solely
  // when the contact has NO active run, so there is nothing the tap
  // could be answering. What it actually blocked was issue #490: an
  // *automation* sends the buttons, the customer taps one, and the flow
  // whose keyword matches that button never starts. Retyping the label
  // by hand worked, which is the tell — same words, different envelope.
  const candidates = entryTriggerTexts(message);
  switch (type) {
    case "keyword":
      return candidates.some((text) => matchesKeywordTrigger(text, config as unknown as KeywordTriggerConfig, loose)) ? 1 : 0;
    case "first_inbound_message":
      // Also reachable by a tap now: a broadcast template with a
      // quick-reply button can genuinely be what prompts a contact's
      // first-ever inbound.
      return isFirstInbound ? 1 : 0;
    case "instagram_comment": {
      const comment = config as Partial<InstagramCommentTriggerConfig>;
      return comment.also_dm && candidates.some((text) => matchesCommentWords(text, comment)) ? 1 : 0;
    }
    case "instagram_story_reply": {
      if (message.kind !== "text" || !message.story_reply) return 0;
      const story = config as StoryReplyTriggerConfig;
      const chosen = story.stories === "chosen";
      if (chosen && !story.media?.some(({ id }) => id === message.story_id)) return 0;
      if (story.keywords?.length && !matchesCommentWords(message.text, story)) return 0;
      return chosen ? 3 : 2;
    }
    // Comments on a live arrive by dispatchCommentToFlows.
    default:
      return 0;
  }
}
