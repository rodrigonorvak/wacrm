import type { InstagramCommentTriggerConfig } from "./types";

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The words of a text without accents, capitals or punctuation. */
export const words = (text: string) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Shorter words turn into other real words with a single wrong letter. */
const TYPO_MIN_LENGTH = 5;

/** One letter missing, extra, wrong or swapped with its neighbour. */
export function oneTypoApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    );
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/** Whether a comment (or a direct message) has one of the words of the trigger. */
export function matchesCommentWords(
  text: string,
  cfg: Partial<Pick<InstagramCommentTriggerConfig, "keywords" | "typos">>,
): boolean {
  const said = words(text);
  if (said.length === 0) return false;
  return (cfg.keywords ?? []).some((keyword) => {
    const wanted = words(keyword);
    if (wanted.length === 0) return false;
    return said.some((_, start) =>
      wanted.every((word, i) => {
        const candidate = said[start + i];
        if (candidate === undefined) return false;
        return cfg.typos !== false && word.length >= TYPO_MIN_LENGTH
          ? oneTypoApart(candidate, word)
          : candidate === word;
      }),
    );
  });
}

export interface CommentInput {
  id: string;
  text: string;
  /** The post, and the original one when the comment was made on its ad. */
  mediaIds: string[];
  /** Made during a live broadcast. */
  live?: boolean;
}

export function matchesCommentTrigger(
  comment: CommentInput,
  cfg: Partial<InstagramCommentTriggerConfig>,
): boolean {
  if (
    cfg.posts !== "any" &&
    !(cfg.media ?? []).some(({ id }) => comment.mediaIds.includes(id))
  ) {
    return false;
  }
  return matchesCommentText(comment.text, cfg);
}

function matchesCommentText(text: string, cfg: Partial<InstagramCommentTriggerConfig>): boolean {
  if (cfg.words === "any") return true;
  // Exact here: "aceitar com erro" is about being wanted, not about being refused.
  if (matchesCommentWords(text, { keywords: cfg.exclude, typos: false })) return false;
  return matchesCommentWords(text, cfg);
}

/** 0 = not for this trigger. A chosen post comes before "any post". */
export function commentRank(comment: CommentInput, type: string, config: Record<string, unknown>): number {
  const cfg = config as Partial<InstagramCommentTriggerConfig>;
  if (comment.live) return type === "instagram_live_comment" && matchesCommentText(comment.text, cfg) ? 1 : 0;
  if (type !== "instagram_comment" || !matchesCommentTrigger(comment, cfg)) return 0;
  return cfg.posts === "any" ? 1 : 2;
}

/** A public answer at random, so the replies do not all look the same. */
export function pickPublicReply(
  cfg: Partial<InstagramCommentTriggerConfig>,
): string | null {
  const options = (cfg.public_replies ?? []).filter((text) => text.trim());
  return options.length > 0
    ? options[Math.floor(Math.random() * options.length)].trim()
    : null;
}
