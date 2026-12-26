/**
 * What can start a flow. A flow has a list of triggers and any of them starts
 * it. `trigger_type` and `trigger_config` keep the first one, and are all there
 * is in flows saved before migration 121.
 */
import { CONTACT_TRIGGERS, MAX_CONDITIONS } from "./contact-trigger";
import type { ChannelTriggerId, FlowChannel, FlowTrigger, FlowTriggerType, InstagramCommentTriggerConfig, TriggerId } from "./types";

export type { FlowTrigger, TriggerId };

export interface TriggerState {
  trigger_type: FlowTriggerType;
  trigger_config: Record<string, unknown>;
}

/** What the person does on the channel. Every channel also has CONTACT_TRIGGERS. */
export const CHANNEL_TRIGGERS: Record<FlowChannel, ChannelTriggerId[]> = {
  instagram: [
    "instagram_comment", "instagram_story_reply", "keyword", "instagram_ad",
    "instagram_live_comment", "instagram_ref_link", "first_inbound_message",
  ],
  whatsapp: ["keyword", "first_inbound_message"],
};
export const MAX_TRIGGERS = 20;

export const triggerWords = (config: Record<string, unknown>): string[] =>
  Array.isArray(config.keywords)
    ? config.keywords.filter((word): word is string => typeof word === "string")
    : [];

export const commentConfig = (config: Record<string, unknown>): InstagramCommentTriggerConfig => ({
  ...defaultCommentConfig(),
  ...config,
});

export const FIRST_REPLIES = ["Já te mandei no direct", "Pode deixar que vou te mandar no direct"];

function defaultCommentConfig(): InstagramCommentTriggerConfig {
  return {
    posts: "chosen",
    media: [],
    words: "chosen",
    keywords: [],
    typos: true,
    public_replies: FIRST_REPLIES,
    also_dm: false,
  };
}

const randomId = (length: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (byte) => (byte % 36).toString(36)).join("");

function firstConfig(id: TriggerId): Record<string, unknown> {
  switch (id) {
    case "instagram_comment":
      return { ...defaultCommentConfig() };
    case "instagram_live_comment":
      return { words: "chosen", keywords: [], typos: true };
    case "instagram_ref_link":
      return { ref: `link-${randomId(6)}` };
    case "instagram_ad":
      return { ads: "any", ad_ids: [] };
    case "first_inbound_message":
    case "contact_created":
      return {};
    case "custom_field_changed":
      return { field_id: "" };
    case "system_field_changed":
      return { field: "" };
    case "tag_added":
    case "tag_removed":
      return { tags: "chosen", tag_ids: [] };
    case "contact_date":
      return { source: "custom_field", field_id: "", when: "before", days: 0, time: "09:00", yearly: false };
    default:
      return { keywords: [] };
  }
}

export const newTrigger = (id: TriggerId): TriggerState => ({ trigger_type: id, trigger_config: firstConfig(id) });

export const newFlowTrigger = (type: TriggerId): FlowTrigger => ({ id: `t${randomId(9)}`, type, config: firstConfig(type) });

/** A copy waits for its own next post and has its own link. */
export function copyTrigger({ type, config, name }: FlowTrigger): FlowTrigger {
  const copy = newFlowTrigger(type);
  return {
    ...copy,
    ...(name ? { name: `${name} (cópia)`.slice(0, MAX_NAME) } : {}),
    config: {
      ...structuredClone(config),
      ...(type === "instagram_ref_link" ? copy.config : {}),
      ...(config.posts === "next" ? { media: [], since: undefined } : {}),
    },
  };
}

/** The triggers of a flow or of a published version, old or new. */
export function flowTriggers(flow: TriggerState & { triggers?: FlowTrigger[] | null }): FlowTrigger[] {
  if (flow.triggers?.length) return flow.triggers;
  return flow.trigger_type === "manual"
    ? []
    : [{ id: "1", type: flow.trigger_type, config: flow.trigger_config ?? {} }];
}

/** The columns that store the list. */
export const triggerColumns = (triggers: FlowTrigger[]) => ({
  triggers,
  trigger_type: triggers[0]?.type ?? ("manual" as FlowTriggerType),
  trigger_config: triggers[0]?.config ?? {},
});

const MAX_NAME = 60;

/**
 * The columns to write for what the editor sent: the list, or the single
 * trigger of the quick automation. Null when it is not valid, undefined when
 * nothing about triggers was sent.
 */
export function readTriggers(
  body: { triggers?: unknown; trigger_type?: FlowTriggerType; trigger_config?: Record<string, unknown> },
  channel: FlowChannel,
) {
  if (body.triggers === undefined && body.trigger_type === undefined) return undefined;
  const list = parseTriggers(
    body.triggers ?? flowTriggers({ trigger_type: body.trigger_type!, trigger_config: body.trigger_config ?? {} }),
    channel,
  );
  return list && triggerColumns(list);
}

/** Reads what came from outside. Null when it is not a list of triggers of the channel. */
export function parseTriggers(input: unknown, channel: FlowChannel): FlowTrigger[] | null {
  if (!Array.isArray(input) || input.length > MAX_TRIGGERS) return null;
  const seen = new Set<string>();
  const triggers: FlowTrigger[] = [];
  for (const item of input) {
    const { id, type, config, name } = (item ?? {}) as Partial<FlowTrigger>;
    if (typeof id !== "string" || !/^[\w-]{1,40}$/.test(id) || seen.has(id)) return null;
    if (!type || !([...CHANNEL_TRIGGERS[channel], ...CONTACT_TRIGGERS] as TriggerId[]).includes(type)) return null;
    if (!config || typeof config !== "object" || Array.isArray(config)) return null;
    const { conditions } = config;
    if (conditions !== undefined && !(Array.isArray(conditions) && conditions.length <= MAX_CONDITIONS
      && conditions.every((one) => one && typeof one === "object"))) return null;
    seen.add(id);
    const title = typeof name === "string" ? name.trim().slice(0, MAX_NAME) : "";
    triggers.push({ id, type, config, ...(title ? { name: title } : {}) });
  }
  return triggers;
}
