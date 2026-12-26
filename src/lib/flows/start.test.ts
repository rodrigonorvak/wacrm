import { describe, expect, it } from "vitest";
import { commentRank } from "./comment-trigger";
import { matchesKeywordTrigger, triggerRank } from "./start";
import { copyTrigger, flowTriggers, newFlowTrigger, parseTriggers, readTriggers } from "./triggers";
import type { KeywordTriggerConfig, ParsedInbound, TriggerId } from "./types";
import { validateFlowForActivation } from "./validate";

const said = (text: string, extra = {}): ParsedInbound => ({ kind: "text", text, meta_message_id: "m", ...extra });
const rank = (type: TriggerId, config: Record<string, unknown>, message: ParsedInbound, first = false) =>
  triggerRank({ type, config }, message, first, true);

describe("ways to compare a message", () => {
  const matches = (text: string, cfg: Partial<KeywordTriggerConfig>) =>
    matchesKeywordTrigger(text, { keywords: ["Preço"], ...cfg }, true);
  it.each([
    ["contains", "qual o preço?", true], ["contains", "quais os precos", true], ["contains", "oi", false],
    ["exact", "PREÇO!", true], ["exact", "o preço", false],
    ["word", "o preco, por favor", true], ["word", "os preços", false],
    ["starts", "Preço do curso", true], ["starts", "o preço", false],
    ["excludes", "bom dia", true], ["excludes", "tem preço?", false],
  ] as const)("%s: %s", (match_type, text, expected) => {
    expect(matches(text, { match_type })).toBe(expected);
  });
  it("needs every condition", () => {
    const rules = [{ match_type: "excludes" as const, keywords: ["boleto"] }, { match_type: "contains" as const, keywords: [] }];
    expect(matches("preço do curso", { rules })).toBe(true);
    expect(matches("preço do boleto", { rules })).toBe(false);
  });
  it("starts on nothing without words", () => {
    expect(matches("oi", { keywords: [], match_type: "excludes" })).toBe(false);
    expect(matches("oi", { keywords: [" "], match_type: "contains" })).toBe(false);
  });
  it("keeps accents apart where it always did (WhatsApp)", () => {
    expect(matchesKeywordTrigger("preco", { keywords: ["preço"] })).toBe(false);
  });
});

describe("what starts a flow", () => {
  const link = { referral: { source: "SHORTLINKS", ref: "bio" } };
  const ad = { referral: { source: "ADS", ad_id: "9" } };
  it("link: only its own code, before or with the first message", () => {
    expect(rank("instagram_ref_link", { ref: "bio" }, said("", { opened: true, ...link }))).toBeGreaterThan(0);
    expect(rank("instagram_ref_link", { ref: "bio" }, said("oi", link))).toBeGreaterThan(rank("keyword", { keywords: ["oi"] }, said("oi", link)));
    expect(rank("instagram_ref_link", { ref: "outro" }, said("oi", link))).toBe(0);
    expect(rank("instagram_ref_link", { ref: "" }, said("oi", { referral: {} }))).toBe(0);
    expect(rank("instagram_ref_link", { ref: "bio" }, said("oi", { referral: { source: "ADS", ref: "bio" } }))).toBe(0);
  });
  it("opening by a link is not a message", () => {
    expect(rank("first_inbound_message", {}, said("", { opened: true, ...link }), true)).toBe(0);
  });
  it("ad: any or the chosen one", () => {
    expect(rank("instagram_ad", { ads: "any" }, said("oi", ad))).toBeGreaterThan(0);
    expect(rank("instagram_ad", { ads: "chosen", ad_ids: ["9"] }, said("oi", ad))).toBeGreaterThan(0);
    expect(rank("instagram_ad", { ads: "chosen", ad_ids: ["8"] }, said("oi", ad))).toBe(0);
    expect(rank("instagram_ad", { ads: "any" }, said("oi", link))).toBe(0);
  });
  it("story: the chosen one comes before any story", () => {
    const answer = said("quero", { story_reply: true, story_id: "s1" });
    const chosen = { stories: "chosen", media: [{ id: "s1", permalink: "" }] };
    expect(rank("instagram_story_reply", chosen, answer)).toBeGreaterThan(rank("instagram_story_reply", {}, answer));
    expect(rank("instagram_story_reply", { ...chosen, media: [{ id: "s2", permalink: "" }] }, answer)).toBe(0);
    expect(rank("instagram_story_reply", { ...chosen, keywords: ["preço"] }, answer)).toBe(0);
  });
  it("live and post comments do not mix", () => {
    const comment = { id: "c", text: "quero", mediaIds: ["p"] };
    const live = { words: "chosen", keywords: ["quero"] };
    const post = { ...live, posts: "any" };
    expect(commentRank({ ...comment, live: true }, "instagram_live_comment", live)).toBe(1);
    expect(commentRank({ ...comment, live: true }, "instagram_comment", post)).toBe(0);
    expect(commentRank(comment, "instagram_live_comment", live)).toBe(0);
    expect(commentRank(comment, "instagram_comment", { ...post, posts: "next", media: [] })).toBe(0);
    expect(commentRank(comment, "instagram_comment", { ...post, posts: "next", media: [{ id: "p" }] })).toBe(2);
  });
});

describe("list of triggers", () => {
  it("reads flows saved with a single trigger", () => {
    expect(flowTriggers({ trigger_type: "keyword", trigger_config: { keywords: ["oi"] }, triggers: [] }))
      .toEqual([{ id: "1", type: "keyword", config: { keywords: ["oi"] } }]);
    expect(flowTriggers({ trigger_type: "manual", trigger_config: {} })).toEqual([]);
  });
  it("refuses what is not of the channel or not a list", () => {
    const trigger = newFlowTrigger("instagram_ad");
    expect(parseTriggers([trigger], "instagram")).toEqual([trigger]);
    expect(parseTriggers([trigger], "whatsapp")).toBeNull();
    expect(parseTriggers([trigger, trigger], "instagram")).toBeNull();
    expect(parseTriggers([{ ...trigger, config: [] }], "instagram")).toBeNull();
    expect(parseTriggers("x", "instagram")).toBeNull();
    expect(readTriggers({}, "instagram")).toBeUndefined();
    expect(readTriggers({ triggers: [] }, "instagram")).toEqual({ triggers: [], trigger_type: "manual", trigger_config: {} });
  });
  it("a copy has its own link and waits for its own post", () => {
    const link = newFlowTrigger("instagram_ref_link");
    expect(copyTrigger(link).config.ref).not.toBe(link.config.ref);
    const next = { id: "a", type: "instagram_comment" as const, config: { posts: "next", since: "x", media: [{ id: "1" }] } };
    expect(copyTrigger(next).config).toMatchObject({ media: [], since: undefined });
  });
  it("points at the trigger that is missing something", () => {
    const issues = validateFlowForActivation({
      channel: "instagram", name: "x", trigger_type: "manual", trigger_config: {}, entry_node_id: null,
      triggers: [
        { id: "ok", type: "first_inbound_message", config: {} },
        { id: "bad", type: "instagram_ref_link", config: { ref: "olá mundo" } },
      ],
    }, []).filter(({ scope }) => scope === "trigger");
    expect(issues.map(({ trigger_id }) => trigger_id)).toEqual(["bad"]);
  });
});
