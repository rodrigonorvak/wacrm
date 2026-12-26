/**
 * Type definitions for the Flows runtime.
 *
 * These mirror the Supabase schema added in migration 010 (`flows`,
 * `flow_nodes`, `flow_runs`, `flow_run_events`) plus the discriminated
 * unions the engine uses to typecheck node configs.
 *
 * Schema invariants enforced here that the DB CHECK constraints don't:
 *   - Each node_type maps to one config shape — adding a new node_type
 *     requires adding the matching config interface AND extending
 *     `FlowNodeConfig` so the engine's exhaustiveness checks light up.
 *   - Edges live INSIDE the config (each button row / list row carries
 *     `next_node_key`). The DB schema doesn't model this — the
 *     validator (PR #3) catches missing or orphan edges at save time.
 *
 * `next_node_key` is the stable string id stored in `flow_nodes.node_key`,
 * not a UUID, so flows can be cloned / templated without rewriting
 * references in JSONB.
 */

import type { ActionsNodeConfig } from "./actions";
import type { AiStepConfig, ConditionsConfig, NoteConfig, RandomizerConfig } from "./logic";
import type { MessageNodeConfig } from "./message";

// ============================================================
// Node configs (discriminated union by node_type)
// ============================================================

export interface StartNodeConfig {
  /** Stable node_key of the first real node to advance to. */
  next_node_key: string;
}

export interface SendMessageNodeConfig {
  /** Plain text sent to the customer; can interpolate {{vars.X}}. */
  text: string;
  /** Auto-advance target after the message lands at Meta. */
  next_node_key: string;
}

export interface SendButtonsNodeConfig {
  text: string;
  /** Optional header / footer lines around the buttons. */
  header_text?: string;
  footer_text?: string;
  /** 1-3 buttons; Meta cap enforced in meta-api validation. */
  buttons: Array<{
    /** Stable id sent back by Meta when this button is tapped. */
    reply_id: string;
    /** Visible label (≤ 20 chars per Meta). */
    title: string;
    /** node_key the runner advances to when this button is tapped. */
    next_node_key: string;
  }>;
}

export interface SendListNodeConfig {
  text: string;
  /** Label of the tap-to-expand button on the message bubble. */
  button_label: string;
  header_text?: string;
  footer_text?: string;
  /** 1-10 rows TOTAL across sections; cap enforced in meta-api. */
  sections: Array<{
    title?: string;
    rows: Array<{
      reply_id: string;
      title: string;
      description?: string;
      next_node_key: string;
    }>;
  }>;
}

/**
 * Sends a single image / video / document via WhatsApp, then
 * auto-advances. The media file is uploaded to the `flow-media`
 * Supabase Storage bucket by the builder; `media_url` is the public
 * URL Meta fetches at send time.
 *
 * Why one node with a `media_type` discriminator (rather than three
 * separate node types): Meta's send-side payload differs only in the
 * top-level key (`image` / `video` / `document`) and the
 * filename-on-document quirk. Modeling three node types would triple
 * the builder forms, engine cases, and add-menu entries for no
 * meaningful behavioural difference.
 */
export interface SendMediaNodeConfig {
  media_type: "image" | "video" | "document";
  /** Public URL Meta will fetch. Uploaded via the builder's file picker. */
  media_url: string;
  /** Optional caption shown under the media (Meta caps at 1024 chars). */
  caption?: string;
  /**
   * Filename shown in the recipient's chat. Documents only — Meta
   * ignores it for image/video. Defaults to the file's original name
   * at upload time; the user can edit it.
   */
  filename?: string;
  /** Auto-advance target after the send lands at Meta. */
  next_node_key: string;
}

export interface HandoffNodeConfig {
  /** Optional internal note written to flow_run_events.payload.note. */
  note?: string;
  /**
   * Optional agent user_id to assign on the conversation when this
   * node fires. Leave unset to flip the status without assignment.
   */
  assign_to?: string;
}

/**
 * Captures the customer's next free-text reply into
 * `flow_runs.vars[var_key]`, then advances.
 *
 * v1.5 ships without runtime validation (`validation` is accepted on
 * the config for forward compat but ignored by the runner); the
 * builder still surfaces the field so users can author flows that
 * v2 will start enforcing.
 */
export interface CollectInputNodeConfig {
  /** Prompt text sent to the customer before they reply. */
  prompt_text: string;
  /**
   * Key under which to store the captured text in
   * `flow_runs.vars`. Stable identifier — used by downstream
   * `condition` nodes and `handoff` notes via interpolation.
   */
  var_key: string;
  /**
   * Reserved for v2. Accepted on the config but ignored by the v1.5
   * runner — captures any non-empty text.
   */
  validation?: "any" | "email" | "phone" | "regex";
  /** Used only when `validation === 'regex'`. */
  regex?: string;
  /** Node to advance to after capture. */
  next_node_key: string;
}

export type ConditionOperator =
  | "equals"
  | "contains"
  | "present"
  | "absent";

export type ConditionSubject = "var" | "tag" | "contact_field" | "instagram_follows";

/**
 * Routes the run based on a predicate over the contact's tags,
 * profile fields, or stored vars. Always auto-advances — no Meta
 * call, no customer-side input.
 */
export interface ConditionNodeConfig {
  subject: ConditionSubject;
  /**
   * For `var`: the key in flow_runs.vars.
   * For `tag`: the tag UUID (matched against contact_tags).
   * For `instagram_follows`: empty, there is nothing to compare.
   * For `contact_field`: one of 'name' | 'email' | 'phone' | 'company'.
   */
  subject_key: string;
  operator: ConditionOperator;
  /** Compared against `subject` for `equals`/`contains`. Ignored for `present`/`absent`. */
  value?: string;
  /** Node to advance to when the predicate evaluates true. */
  true_next: string;
  /** Node to advance to when it evaluates false. */
  false_next: string;
}

export interface SetTagNodeConfig {
  mode: "add" | "remove";
  /** Tag UUID. The builder picks from the user's existing tags. */
  tag_id: string;
  next_node_key: string;
}

export type WaitUnit = "seconds" | "minutes" | "hours" | "days";

/** Parks the run and continues by itself after the given time, or on a date. */
export interface WaitNodeConfig {
  amount: number;
  unit: WaitUnit;
  /** A length of time when missing. */
  mode?: "duration" | "date";
  /** Brasília time. A custom field can bring its own time. */
  date?: { source: "fixed" | "custom_field"; day: string; time: string; field_id: string };
  /** Continues only inside these hours. 0 = Sunday. */
  hours?: { from: string; to: string; days: number[] } | null;
  next_node_key: string;
}

/** Ends this flow and starts another one of the same channel. */
export interface StartFlowNodeConfig {
  flow_id: string;
}

export const WAIT_MAX_DAYS = 30;

const WAIT_UNIT_MS: Record<WaitUnit, number> = {
  seconds: 1000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
};

/** Length of a wait in ms, or null when the config is not usable. */
export function waitDurationMs(cfg: Partial<Pick<WaitNodeConfig, "amount" | "unit">>, maxDays = WAIT_MAX_DAYS): number | null {
  const unit = cfg.unit ? WAIT_UNIT_MS[cfg.unit] : undefined;
  if (!unit || !Number.isInteger(cfg.amount) || (cfg.amount as number) < 1) {
    return null;
  }
  const ms = (cfg.amount as number) * unit;
  return ms <= maxDays * WAIT_UNIT_MS.days ? ms : null;
}

// Terminal nodes carry no config — they just stop the run.
export type EndNodeConfig = Record<string, never>;

/**
 * Total union — every concrete node_type the v1 engine understands.
 * Add new node types here and the engine's switch will flag missing
 * cases via TypeScript's exhaustiveness check.
 *
 * v1.5+ additions (collect_input, condition, set_tag, http_fetch) will
 * extend this union — out-of-scope for the v1 engine PR.
 */
export type FlowNodeConfig =
  | { node_type: "start"; config: StartNodeConfig }
  | { node_type: "send_message"; config: SendMessageNodeConfig }
  | { node_type: "send_buttons"; config: SendButtonsNodeConfig }
  | { node_type: "send_list"; config: SendListNodeConfig }
  | { node_type: "send_media"; config: SendMediaNodeConfig }
  | { node_type: "collect_input"; config: CollectInputNodeConfig }
  | { node_type: "condition"; config: ConditionNodeConfig | ConditionsConfig }
  | { node_type: "set_tag"; config: SetTagNodeConfig }
  | { node_type: "wait"; config: WaitNodeConfig }
  | { node_type: "message"; config: MessageNodeConfig }
  | { node_type: "actions"; config: ActionsNodeConfig }
  | { node_type: "randomizer"; config: RandomizerConfig }
  | { node_type: "start_flow"; config: StartFlowNodeConfig }
  | { node_type: "ai"; config: AiStepConfig }
  /** Only seen in the editor: nothing leads to it. */
  | { node_type: "note"; config: NoteConfig }
  | { node_type: "handoff"; config: HandoffNodeConfig }
  | { node_type: "end"; config: EndNodeConfig };

export type FlowNodeType = FlowNodeConfig["node_type"];

// ============================================================
// Triggers (matches `flows.trigger_type` + `trigger_config`)
// ============================================================

export interface KeywordTriggerConfig {
  /** One or more keywords. Match is case-insensitive by default. */
  keywords: string[];
  match_type?: KeywordMatch;
  case_sensitive?: boolean;
  /** Everything else the message also has to satisfy. */
  rules?: KeywordRule[];
  /** "intent": the company's AI compares the message with `intent`. Instagram only. */
  mode?: "words" | "intent";
  intent?: string;
}

/** excludes = the message has none of the words. */
export type KeywordMatch = "exact" | "contains" | "word" | "starts" | "excludes";
export interface KeywordRule {
  match_type: KeywordMatch;
  keywords: string[];
}

// No knobs in v1 — the trigger has a single semantic. Kept as a type
// alias (not an empty interface) for forward compat without tripping
// the no-empty-object-type lint rule.
export type FirstInboundTriggerConfig = Record<string, never>;

/** Someone commented on a post of the connected Instagram account. */
export interface InstagramCommentTriggerConfig {
  /** "next": the first post published after `since`. `media` has it once it exists. */
  posts: "any" | "chosen" | "next";
  media: { id: string; caption: string | null; permalink: string }[];
  /** Written by the server when the flow is activated. */
  since?: string;
  words: "any" | "chosen";
  keywords: string[];
  /** A comment with one of these is left alone. */
  exclude?: string[];
  /** Accepts one wrong letter per word. On when missing. */
  typos?: boolean;
  /** One of them, at random, answers the comment in public. */
  public_replies: string[];
  /** The same words sent by direct message start the flow too. */
  also_dm?: boolean;
}

/** Someone answered a story. No words = any answer. */
export interface StoryReplyTriggerConfig {
  /** Any story when missing. */
  stories?: "any" | "chosen";
  media?: { id: string; permalink: string }[];
  /** Puts a heart on the answer. */
  like?: boolean;
  keywords?: string[];
  typos?: boolean;
}

/** A comment during a live broadcast. */
export type LiveCommentTriggerConfig = Pick<
  InstagramCommentTriggerConfig,
  "words" | "keywords" | "exclude" | "typos"
>;

/** Someone opened the conversation by ig.me/m/<user>?ref=<ref>. */
export interface RefLinkTriggerConfig {
  ref: string;
}

/** Someone came from an ad that opens the Direct. */
export interface AdTriggerConfig {
  ads: "any" | "chosen";
  ad_ids: string[];
}

/** The comment a run started on. Instagram allows one message for it. */
export interface CommentToAnswer {
  id: string;
  answered: boolean;
}

export type SystemField = "name" | "phone" | "email" | "company";

/** Something the contact has to satisfy when the event happens. All of them count. */
export interface ContactCondition {
  subject: "tag" | "custom_field" | "system_field";
  /** Id of the tag or of the custom field, or the system field. */
  key: string;
  /** A tag is only present or absent. */
  operator: "equals" | "not_equals" | "contains" | "present" | "absent";
  value?: string;
}

interface WithConditions {
  conditions?: ContactCondition[];
}
export type ContactCreatedTriggerConfig = WithConditions;
export interface CustomFieldTriggerConfig extends WithConditions {
  field_id: string;
}
export interface SystemFieldTriggerConfig extends WithConditions {
  field: SystemField | "";
}
export interface TagTriggerConfig extends WithConditions {
  tags: "any" | "chosen";
  tag_ids: string[];
}
/** `days` before or after a date of the contact, at `time` in Brasília. */
export interface ContactDateTriggerConfig extends WithConditions {
  source: "custom_field" | "created_at";
  field_id: string;
  when: "before" | "after";
  days: number;
  time: string;
  yearly: boolean;
}

export type ContactTriggerId =
  | "contact_created"
  | "custom_field_changed"
  | "system_field_changed"
  | "tag_added"
  | "tag_removed"
  | "contact_date";

export type FlowTriggerType =
  | ContactTriggerId
  | "keyword"
  | "first_inbound_message"
  | "instagram_comment"
  | "instagram_story_reply"
  | "instagram_live_comment"
  | "instagram_ref_link"
  | "instagram_ad"
  /** Nothing starts it by itself: no trigger was chosen yet. */
  | "manual";

export type TriggerId = Exclude<FlowTriggerType, "manual">;
export type ChannelTriggerId = Exclude<TriggerId, ContactTriggerId>;

/** One of the things that start a flow. */
export interface FlowTrigger {
  id: string;
  type: TriggerId;
  config: Record<string, unknown>;
  /** Given by the author. */
  name?: string;
}

export type FlowTriggerConfig =
  | { trigger_type: "contact_created"; config: ContactCreatedTriggerConfig }
  | { trigger_type: "custom_field_changed"; config: CustomFieldTriggerConfig }
  | { trigger_type: "system_field_changed"; config: SystemFieldTriggerConfig }
  | { trigger_type: "tag_added" | "tag_removed"; config: TagTriggerConfig }
  | { trigger_type: "contact_date"; config: ContactDateTriggerConfig }
  | { trigger_type: "instagram_live_comment"; config: LiveCommentTriggerConfig }
  | { trigger_type: "instagram_ref_link"; config: RefLinkTriggerConfig }
  | { trigger_type: "instagram_ad"; config: AdTriggerConfig }
  | { trigger_type: "instagram_story_reply"; config: StoryReplyTriggerConfig }
  | { trigger_type: "instagram_comment"; config: InstagramCommentTriggerConfig }
  | { trigger_type: "keyword"; config: KeywordTriggerConfig }
  | { trigger_type: "first_inbound_message"; config: FirstInboundTriggerConfig }
  | { trigger_type: "manual"; config: Record<string, never> };

// ============================================================
// DB-row shapes (read by the engine via supabaseAdmin)
// ============================================================

/** Where a flow talks to people. */
export type FlowChannel = "whatsapp" | "instagram";

export interface FlowRow {
  id: string;
  /** Missing only in rows read before migration 119. */
  channel?: FlowChannel;
  /** Account tenancy (NOT NULL post-017). The engine looks up active
   *  flows for inbound dispatch using this field. */
  account_id: string;
  /** Author. Used as a default sender-of-record on engine sends and
   *  preserved on flow_runs for log/audit display. */
  user_id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  trigger_type: FlowTriggerType;
  trigger_config: Record<string, unknown>;
  /** Empty in flows saved before migration 121. */
  triggers?: FlowTrigger[];
  entry_node_id: string | null;
  fallback_policy: FlowFallbackPolicy;
  execution_count: number;
  /** What runs for customers. NULL until the first publish. */
  published_version_id?: string | null;
  /** The draft was saved after the last publish. */
  has_unpublished_changes?: boolean;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Immutable snapshot taken when a flow is published (migration 115). */
export interface FlowVersionRow {
  id: string;
  trigger_type: FlowRow["trigger_type"];
  trigger_config: FlowRow["trigger_config"];
  triggers?: FlowTrigger[];
  entry_node_id: string | null;
  fallback_policy: FlowFallbackPolicy;
  nodes: FlowGraphNode[];
}

/** What the engine needs from a node, whether draft or published. */
export type FlowGraphNode = Pick<
  FlowNodeRow,
  "node_key" | "node_type" | "config"
>;

export interface FlowNodeRow {
  id: string;
  flow_id: string;
  node_key: string;
  node_type: FlowNodeType;
  config: Record<string, unknown>;
  position_x: number;
  position_y: number;
  created_at: string;
}

export interface FlowRunRow {
  id: string;
  channel?: FlowChannel;
  flow_id: string;
  /** Tenancy. Matches flows.account_id; NOT NULL post-017. */
  account_id: string;
  /** Audit. Matches the parent flow.user_id. */
  user_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  status:
    | "active"
    | "completed"
    | "handed_off"
    | "timed_out"
    | "paused_by_agent"
    | "failed";
  current_node_key: string | null;
  /** Published version this run follows until it ends. */
  version_id?: string | null;
  /** Set while the run is parked in a timed wait. */
  resume_at?: string | null;
  wait_count?: number;
  /** Flows that started this one in a row without the person writing (migration 124). */
  hops?: number;
  /** Where the person is inside a message step (migration 123). */
  block_state?: string | null;
  last_prompt_message_id: string | null;
  vars: Record<string, unknown>;
  reprompt_count: number;
  started_at: string;
  last_advanced_at: string;
  ended_at: string | null;
  end_reason: string | null;
  /** Not a column: only while the run is starting. */
  comment?: CommentToAnswer;
  /** Not a column: what was already sent and paused since the last answer. */
  spent?: { messages: number; seconds: number };
}

// ============================================================
// Fallback policy (matches flows.fallback_policy JSONB)
// ============================================================

export interface FlowFallbackPolicy {
  /** What to do when the customer reply doesn't match any option. */
  on_unknown_reply: "reprompt" | "handoff" | "ignore";
  /** Max reprompts before applying `on_exhaust`. */
  max_reprompts: number;
  /** Stale-run sweep cutoff. */
  on_timeout_hours: number;
  /** What to do once max_reprompts has been hit. */
  on_exhaust: "handoff" | "end";
}

export const DEFAULT_FALLBACK_POLICY: FlowFallbackPolicy = {
  on_unknown_reply: "reprompt",
  max_reprompts: 2,
  on_timeout_hours: 24,
  on_exhaust: "handoff",
};

// ============================================================
// Engine input — what `dispatchInboundToFlows` accepts
// ============================================================

/**
 * Normalised view of an inbound message that the runner needs. The
 * webhook lifts this out of the raw Meta payload before invoking the
 * runner; keeps the runner free of any WhatsApp-API specifics.
 */
export type ParsedInbound =
  | {
      kind: "text";
      /** The user's typed message body. */
      text: string;
      /** Meta's `messages[0].id` — used for idempotency. */
      meta_message_id: string;
      /** Written as an answer to a story of the company. */
      story_reply?: boolean;
      story_id?: string;
      /** Only opened the conversation by a link: there is no text. */
      opened?: boolean;
      referral?: InboundReferral;
    }
  | {
      kind: "interactive_reply";
      /** The reply_id of the tapped button or list row. */
      reply_id: string;
      /** The visible title of the tapped option (for logging). */
      reply_title: string;
      meta_message_id: string;
      referral?: InboundReferral;
    };

/** Where the person came from, as Instagram tells. */
export interface InboundReferral {
  source?: string;
  ref?: string;
  ad_id?: string;
}

export interface DispatchInboundInput {
  /** Account tenancy key. Drives the lookup of active flows and the
   *  idempotency check for previously-seen inbound message_ids. */
  accountId: string;
  /** Sender-of-record for the bot's outbound prompts on engine
   *  sends. Set by the webhook to the WhatsApp config owner. */
  userId: string;
  contactId: string;
  conversationId: string;
  /** Only flows of this channel react. WhatsApp when missing. */
  channel?: FlowChannel;
  message: ParsedInbound;
}

export interface DispatchInboundResult {
  /**
   * True iff the runner handled the message — it either advanced an
   * existing run or started a new one matching a flow trigger.
   * Webhook uses this to decide whether to also fire automations.
   */
  consumed: boolean;
  /** For diagnostics / logging — null when not consumed. */
  flow_run_id?: string;
  /** For diagnostics. */
  outcome?:
    | "advanced"
    | "started"
    | "completed"
    | "handed_off"
    | "fallback_fired"
    | "duplicate_inbound_ignored"
    /** A person is in charge of the conversation; the bot stays quiet. */
    | "human_in_charge"
    /** The run is in a timed wait and is not expecting an answer. */
    | "waiting"
    | "no_match";
}

// ============================================================
// Helpers — exhaustiveness assertions
// ============================================================

/**
 * Throws a typed compile-time error if the switch over a discriminated
 * union forgets a case. Used in the engine's node-type switch.
 */
export function assertNever(x: never): never {
  throw new Error(`Unhandled node type: ${JSON.stringify(x)}`);
}
