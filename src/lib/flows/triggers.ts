/**
 * What can start a flow, as the editor shows it. A flow that starts on
 * comments may also start by direct message with the same words, which
 * appears as a second trigger.
 */
import type { FlowChannel, FlowTriggerType, InstagramCommentTriggerConfig } from "./types";

export type TriggerId = Exclude<FlowTriggerType, "manual">;

export interface TriggerState {
  trigger_type: FlowTriggerType;
  trigger_config: Record<string, unknown>;
}

export const CHANNEL_TRIGGERS: Record<FlowChannel, TriggerId[]> = {
  instagram: ["instagram_comment", "instagram_story_reply", "keyword", "first_inbound_message"],
  whatsapp: ["keyword", "first_inbound_message"],
};

export const NO_TRIGGER: TriggerState = { trigger_type: "manual", trigger_config: {} };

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

export function newTrigger(id: TriggerId): TriggerState {
  return {
    trigger_type: id,
    trigger_config:
      id === "instagram_comment"
        ? { ...defaultCommentConfig() }
        : id === "first_inbound_message"
          ? {}
          : { keywords: [] },
  };
}

export function currentTriggers({ trigger_type: type, trigger_config: config }: TriggerState): TriggerId[] {
  if (type === "manual") return [];
  return type === "instagram_comment" && config.also_dm ? [type, "keyword"] : [type];
}

/** Comment and word by direct message live together; any other choice replaces what was there. */
export function addTrigger(state: TriggerState, id: TriggerId): TriggerState {
  if (currentTriggers(state).includes(id)) return state;
  if (state.trigger_type === "instagram_comment" && id === "keyword") {
    return { ...state, trigger_config: { ...state.trigger_config, also_dm: true } };
  }
  const next = newTrigger(id);
  if (state.trigger_type === "keyword" && id === "instagram_comment") {
    next.trigger_config = { ...next.trigger_config, keywords: triggerWords(state.trigger_config), also_dm: true };
  }
  return next;
}

export function removeTrigger(state: TriggerState, id: TriggerId): TriggerState {
  if (state.trigger_type === "instagram_comment" && state.trigger_config.also_dm) {
    return id === "keyword"
      ? { ...state, trigger_config: { ...state.trigger_config, also_dm: false } }
      : { trigger_type: "keyword", trigger_config: { keywords: triggerWords(state.trigger_config) } };
  }
  return NO_TRIGGER;
}
