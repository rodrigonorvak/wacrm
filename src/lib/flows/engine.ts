/**
 * Flow runner.
 *
 * The single entry point `dispatchInboundToFlows` is called by the
 * WhatsApp webhook on every inbound message *for an account that has
 * opted into the Flows beta*. It decides whether the message belongs
 * to an active conversation flow (advance it) or matches the entry
 * trigger of an active flow (start a new run) — and reports back to
 * the webhook so the webhook knows whether to also fire automations.
 *
 * Architecture in a sentence: the runner walks the customer through
 * a DB-stored node graph, suspending only at nodes that need
 * customer input. Each tap or text reply wakes it back up.
 *
 * What lives here vs elsewhere:
 *   - Pure decision logic (which button matched, where to advance to,
 *     when to fallback) — here.
 *   - DB shape (table reads/writes) — here.
 *   - Meta API calls — `meta-send.ts` (engineSendInteractive*).
 *   - Policy resolution (reprompt vs handoff vs end) — `fallback.ts`.
 *   - Type definitions — `types.ts`.
 *
 * Concurrency model:
 *   - Idempotency on `meta_message_id`: the runner refuses to advance
 *     an active run twice for the same Meta message — protects against
 *     Meta's retries.
 *   - Optimistic UPDATE with `current_node_key` precondition: two
 *     simultaneous taps for the same run collide at the DB layer; the
 *     second is a no-op.
 *   - Partial unique index `idx_one_active_run_per_contact`: two
 *     simultaneous starts for the same contact collide; the second
 *     INSERT raises 23505 and the runner catches & exits.
 */

import { supabaseAdmin } from "./admin-client";
import {
  engineSendInteractiveButtons,
  engineSendInteractiveList,
  engineSendMedia,
  engineSendText,
} from "./meta-send";
import {
  sendFlowMedia,
  sendFlowOptions,
  sendFlowText,
} from "@/lib/instagram/flow-send";
import { followsOnInstagram, sendInstagramPublicReply, sendInstagramReaction } from "@/lib/instagram/send";
import {
  commentRank,
  pickPublicReply,
  words,
  type CommentInput,
} from "./comment-trigger";
import { conditionsOf, loadContactSnapshot, matchesEvent, meetsCondition, type ContactEvent } from "./contact-trigger";
import { matchIntent } from "./intent";
import { triggerRank } from "./start";
import { flowTriggers, type FlowTrigger } from "./triggers";
import { decideFallback, resolveFallbackPolicy } from "./fallback";
import { matchOption } from "./answers";
import { buttonsOf, choicesOf, messageOf, waitsForChoice, type QuestionBlock } from "./message";
import { actionsOf } from "./actions";
import { MAX_PAUSE_PER_ANSWER, runAction } from "./action-run";
import { aiTurn } from "./ai-run";
import { aiStepOf, collectKey, pathName, pickPath, randomizerOf, steadyRoll, stepConditions, waitEnd } from "./logic";
import { fieldValue, meetsConditions, ProfileUnknownError } from "./logic-run";
import { INSTAGRAM_TEXT_BYTES, textBytes } from "@/lib/instagram/constants";
import { answerValue, retryText, saveAnswer, saveField, sendBlock, sendQuestion } from "./message-run";
import { addContactTagAndDispatch } from "@/lib/contacts/tag-events";
import { removeContactTag } from "@/lib/contacts/tag-write";
import { automationStatus } from "@/lib/conversations/automation";
import {
  type CollectInputNodeConfig,
  type CommentToAnswer,
  type ConditionNodeConfig,
  type DispatchInboundInput,
  type DispatchInboundResult,
  type FlowChannel,
  type FlowGraphNode,
  type FlowRow,
  type FlowRunRow,
  type FlowVersionRow,
  type ParsedInbound,
  type SendButtonsNodeConfig,
  type SendListNodeConfig,
  type SendMediaNodeConfig,
  type SendMessageNodeConfig,
  type SetTagNodeConfig,
  type StartNodeConfig,
  type InstagramCommentTriggerConfig,
  type WaitNodeConfig,
  waitDurationMs,
} from "./types";

// ============================================================
// Pure helpers — extracted so engine.test.ts can exercise them
// without a Supabase / Meta mock.
// ============================================================

/**
 * Given a node + the customer's reply_id, return the next_node_key
 * to advance to, or `null` if no option matches.
 */
export function matchReplyId(
  node: { node_type: string; config: Record<string, unknown> },
  reply_id: string,
): string | null {
  if (node.node_type === "send_buttons") {
    const cfg = node.config as unknown as SendButtonsNodeConfig;
    const hit = cfg.buttons?.find((b) => b.reply_id === reply_id);
    return hit?.next_node_key ?? null;
  }
  if (node.node_type === "send_list") {
    const cfg = node.config as unknown as SendListNodeConfig;
    for (const section of cfg.sections ?? []) {
      const hit = section.rows?.find((r) => r.reply_id === reply_id);
      if (hit) return hit.next_node_key;
    }
    return null;
  }
  return null;
}

/**
 * The option whose title was typed instead of tapped. Instagram hides the
 * options once the person types, and does not show them on every device.
 */
export function matchOptionTitle(
  node: { node_type: string; config: Record<string, unknown> },
  text: string,
): string | null {
  if (node.node_type !== "send_buttons") return null;
  const same = (value: string) => words(value).join(" ") || value.trim();
  const typed = same(text);
  const cfg = node.config as unknown as SendButtonsNodeConfig;
  const hit = cfg.buttons?.find((b) => same(b.title) === typed);
  return hit?.next_node_key ?? null;
}

/** Nodes that advance to a next_node_key without waiting for input. */
export function isAutoAdvancing(node_type: string): boolean {
  return (
    node_type === "start" ||
    node_type === "send_message" ||
    node_type === "send_media" ||
    node_type === "condition" ||
    node_type === "set_tag" ||
    node_type === "actions" ||
    node_type === "randomizer"
  );
}

/** Nodes that send a prompt and suspend awaiting a customer reply. */
export function isSuspending(node_type: string): boolean {
  return (
    node_type === "send_buttons" ||
    node_type === "send_list" ||
    node_type === "collect_input" ||
    node_type === "message" ||
    node_type === "ai"
  );
}

/** Nodes that park the run until a set time, with no answer expected. */
export function isTimed(node_type: string): boolean {
  return node_type === "wait";
}

/** Nodes that end the run. */
export function isTerminal(node_type: string): boolean {
  return node_type === "handoff" || node_type === "end" || node_type === "start_flow";
}

/**
 * Evaluate a `condition` node's predicate against the current run
 * state. Exported pure for unit testing — the engine wraps it with a
 * DB lookup for `tag` / `contact_field` subjects.
 */
export function evaluateConditionPredicate(args: {
  operator: ConditionNodeConfig["operator"];
  /**
   * Resolved value of the subject. `undefined` means the subject is
   * absent (no var with that key / no such tag / contact field is
   * null). Pure function: caller does the DB lookup.
   */
  subjectValue: string | undefined;
  /** The configured comparison value, when applicable. */
  configValue: string | undefined;
}): boolean {
  switch (args.operator) {
    case "present":
      return args.subjectValue !== undefined && args.subjectValue !== "";
    case "absent":
      return args.subjectValue === undefined || args.subjectValue === "";
    case "equals":
      if (args.subjectValue === undefined) return false;
      return args.subjectValue === (args.configValue ?? "");
    case "contains":
      if (args.subjectValue === undefined) return false;
      return args.subjectValue.includes(args.configValue ?? "");
  }
}

// ============================================================
// DB I/O — wrapped in tiny helpers so the dispatch flow stays
// readable. Errors surface as thrown — the entry point catches.
// ============================================================

type AdminClient = ReturnType<typeof supabaseAdmin>;

/** The run that is talking to the person. The ones parked in a wait do not count. */
async function loadActiveRunForContact(
  db: AdminClient,
  accountId: string,
  contactId: string,
): Promise<FlowRunRow | null> {
  // The partial unique index `idx_one_active_run_per_contact` was
  // rebuilt in migration 017 over `(account_id, contact_id)` — so
  // "two active runs for one contact in one account" is impossible
  // by design. But a future migration glitch or manual SQL could
  // create one, and .maybeSingle() throws on >1 row — which would
  // kill dispatch for that contact's webhook entirely. .limit(1) is
  // forgiving: pick the newest, let the cron sweep clean up the
  // stale one.
  const { data, error } = await db
    .from("flow_runs")
    .select("*")
    .eq("account_id", accountId)
    .eq("contact_id", contactId)
    .eq("status", "active")
    .is("resume_at", null)
    .order("started_at", { ascending: false })
    .limit(1);
  if (error) {
    console.error("[flows] loadActiveRunForContact error:", error.message);
    return null;
  }
  const rows = (data as FlowRunRow[] | null) ?? [];
  return rows[0] ?? null;
}

async function loadFlow(
  db: AdminClient,
  flowId: string,
): Promise<FlowRow | null> {
  const { data, error } = await db
    .from("flows")
    .select("*")
    .eq("id", flowId)
    .maybeSingle();
  if (error) {
    console.error("[flows] loadFlow error:", error.message);
    return null;
  }
  return (data as FlowRow | null) ?? null;
}

/**
 * Load every node of a flow in one round trip and key them by
 * `node_key`. The advance loop is then in-memory — a 5-node
 * auto-advancing chain costs one SELECT, not five.
 *
 * Returns an empty map on error so the caller can still dispatch
 * cleanly (every subsequent .get() returns undefined → the run
 * fails with node_not_found, same as the old per-node lookup).
 */
async function loadAllNodes(
  db: AdminClient,
  flowId: string,
): Promise<Map<string, FlowGraphNode>> {
  const { data, error } = await db
    .from("flow_nodes")
    .select("*")
    .eq("flow_id", flowId);
  if (error) {
    console.error("[flows] loadAllNodes error:", error.message);
    return new Map();
  }
  const map = new Map<string, FlowGraphNode>();
  for (const row of (data ?? []) as FlowGraphNode[]) {
    map.set(row.node_key, row);
  }
  return map;
}

/**
 * The graph this run follows. A published version never changes, so editing
 * the flow cannot move or break people already in it. Throws when the version
 * cannot be read: a passing database error must not end the run.
 */
async function loadRunNodes(
  db: AdminClient,
  run: FlowRunRow,
): Promise<Map<string, FlowGraphNode>> {
  if (!run.version_id) return loadAllNodes(db, run.flow_id);
  const { data, error } = await db
    .from("flow_versions")
    .select("nodes")
    .eq("id", run.version_id)
    .maybeSingle();
  if (error || !data) {
    throw new Error(`flow version unavailable: ${error?.message ?? run.version_id}`);
  }
  return nodeMap((data as Pick<FlowVersionRow, "nodes">).nodes);
}

function nodeMap(nodes: FlowGraphNode[]): Map<string, FlowGraphNode> {
  return new Map(nodes.map((node) => [node.node_key, node]));
}

/**
 * Whether the bot may still speak in this run. Checked right before every
 * message: a person can step in while a long chain is still sending.
 */
async function canStillSend(
  db: AdminClient,
  run: FlowRunRow,
): Promise<boolean> {
  const { data, error } = await db
    .from("flow_runs")
    .select("status, block_state")
    .eq("id", run.id)
    .maybeSingle();
  if (error) {
    console.error("[flows] canStillSend error:", error.message);
    return false;
  }
  const now = data as Pick<FlowRunRow, "status" | "block_state"> | null;
  // Another state: the person already tapped a button and went somewhere else.
  return now?.status === "active" && (now.block_state ?? null) === (run.block_state ?? null);
}

async function logEvent(
  db: AdminClient,
  flowRunId: string,
  event_type:
    | "started"
    | "node_entered"
    | "message_sent"
    | "reply_received"
    | "fallback_fired"
    | "handoff"
    | "timeout"
    | "error"
    | "completed"
    | "waiting"
    | "resumed",
  node_key: string | null,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await db.from("flow_run_events").insert({
    flow_run_id: flowRunId,
    event_type,
    node_key,
    payload,
  });
  if (error) {
    // Logging failure is non-fatal — surface but don't throw.
    console.error("[flows] logEvent error:", error.message);
  }
}

/**
 * Idempotency check — has a `reply_received` or `started` event with this
 * Meta message_id already been recorded for any of the contact's flow
 * runs? If yes, the inbound is a duplicate (Meta retry) and we
 * exit without re-advancing.
 *
 * Implementation note: scoped to runs belonging to this user/contact
 * so the lookup is cheap (the index on flow_run_events(flow_run_id,
 * event_type) plus the small set of runs per contact).
 */
async function isDuplicateInbound(
  db: AdminClient,
  accountId: string,
  contactId: string,
  metaMessageId: string,
): Promise<boolean> {
  // Fetch ALL run ids for this contact in this account (active +
  // historical). Bounded by how many flows the customer has been
  // through — small.
  const { data: runs } = await db
    .from("flow_runs")
    .select("id")
    .eq("account_id", accountId)
    .eq("contact_id", contactId);
  if (!runs?.length) return false;
  const runIds = runs.map((r) => (r as { id: string }).id);

  const { count } = await db
    .from("flow_run_events")
    .select("id", { count: "exact", head: true })
    .in("flow_run_id", runIds)
    .in("event_type", ["reply_received", "started"])
    .filter("payload->>meta_message_id", "eq", metaMessageId);
  return (count ?? 0) > 0;
}

interface EntryFlow {
  /** With the trigger that fired in `trigger_type` and `trigger_config`. */
  flow: FlowRow;
  version: FlowVersionRow | null;
  trigger: FlowTrigger;
}

/** Every trigger of the live flows of a channel, or of one flow, as published. */
async function loadLiveTriggers(
  db: AdminClient,
  accountId: string,
  only: FlowChannel | { flowId: string },
): Promise<EntryFlow[]> {
  // Pull all active flows for this account. Active set is bounded
  // (the builder discourages double-trigger overlap; partial index
  // makes the lookup index-supported).
  const { data: flows, error } = await db
    .from("flows")
    .select("*")
    .eq("account_id", accountId)
    .eq("status", "active")
    .order("created_at", { ascending: true });
  if (error && typeof only === "object") throw new Error(error.message);
  if (error || !flows) return [];

  const typed = (flows as FlowRow[]).filter((flow) =>
    typeof only === "string" ? (flow.channel ?? "whatsapp") === only : flow.id === only.flowId,
  );
  const versionIds = typed
    .map((flow) => flow.published_version_id)
    .filter((id): id is string => Boolean(id));
  const versions = new Map<string, FlowVersionRow>();
  if (versionIds.length > 0) {
    const { data, error: versionError } = await db
      .from("flow_versions")
      .select("id, trigger_type, trigger_config, triggers, entry_node_id, fallback_policy, nodes")
      .in("id", versionIds);
    if (versionError) throw new Error(versionError.message);
    for (const row of (data ?? []) as FlowVersionRow[]) versions.set(row.id, row);
  }

  return typed.flatMap((draft) => {
    // Match on what was published, never on edits still in the draft.
    const version = draft.published_version_id
      ? versions.get(draft.published_version_id)
      : null;
    if (version === undefined) return [];
    const flow: FlowRow = version
      ? { ...draft, entry_node_id: version.entry_node_id, fallback_policy: version.fallback_policy }
      : draft;
    return flowTriggers(version ?? draft).map((trigger) => ({
      flow: { ...flow, trigger_type: trigger.type, trigger_config: trigger.config },
      version,
      trigger,
    }));
  });
}

/** The highest rank wins; between equals, the oldest flow. */
function pickEntry(entries: EntryFlow[], rank: (trigger: FlowTrigger) => number): EntryFlow | null {
  let best: EntryFlow | null = null;
  let top = 0;
  for (const entry of entries) {
    const value = rank(entry.trigger);
    if (value > top) {
      best = entry;
      top = value;
    }
  }
  return best;
}

// ============================================================
// Node executors — each handles ONE node type. send_buttons and
// send_list also persist `last_prompt_message_id` so the inbox
// thread can quote the prompt the customer is replying to.
// ============================================================

/** A text of the flow, on the channel where the conversation is happening. */
function sendText(run: FlowRunRow, text: string, aiGenerated = false) {
  const args = {
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    text,
  };
  return run.channel === "instagram"
    ? sendFlowText({ ...args, comment: run.comment })
    : engineSendText({ ...args, aiGenerated });
}

async function sendButtonsAndSuspend(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowGraphNode,
): Promise<{ outcome: "advanced"; node_key: string }> {
  const cfg = node.config as unknown as SendButtonsNodeConfig;
  const args = {
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    bodyText: cfg.text,
    headerText: cfg.header_text,
    footerText: cfg.footer_text,
    buttons: cfg.buttons.map((b) => ({ id: b.reply_id, title: b.title })),
  };
  const { whatsapp_message_id } =
    run.channel === "instagram"
      ? await sendFlowOptions({ ...args, comment: run.comment })
      : await engineSendInteractiveButtons(args);
  await logEvent(db, run.id, "message_sent", node.node_key, {
    node_type: "send_buttons",
    whatsapp_message_id,
  });
  // Look up our internal message id so we can stash it on the run.
  // Cheap — indexed on `messages.message_id`.
  const { data: msg } = await db
    .from("messages")
    .select("id")
    .eq("message_id", whatsapp_message_id)
    .maybeSingle();
  await db
    .from("flow_runs")
    .update({
      last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
    })
    .eq("id", run.id);
  return { outcome: "advanced", node_key: node.node_key };
}

async function sendListAndSuspend(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowGraphNode,
): Promise<{ outcome: "advanced"; node_key: string }> {
  const cfg = node.config as unknown as SendListNodeConfig;
  const { whatsapp_message_id } = await engineSendInteractiveList({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    bodyText: cfg.text,
    buttonLabel: cfg.button_label,
    headerText: cfg.header_text,
    footerText: cfg.footer_text,
    sections: cfg.sections.map((s) => ({
      title: s.title,
      rows: s.rows.map((r) => ({
        id: r.reply_id,
        title: r.title,
        description: r.description,
      })),
    })),
  });
  await logEvent(db, run.id, "message_sent", node.node_key, {
    node_type: "send_list",
    whatsapp_message_id,
  });
  const { data: msg } = await db
    .from("messages")
    .select("id")
    .eq("message_id", whatsapp_message_id)
    .maybeSingle();
  await db
    .from("flow_runs")
    .update({
      last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
    })
    .eq("id", run.id);
  return { outcome: "advanced", node_key: node.node_key };
}

async function executeHandoff(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowGraphNode,
): Promise<void> {
  const cfg = node.config as { assign_to?: string; note?: string };
  const convUpdate: Record<string, unknown> = {
    status: "pending",
    updated_at: new Date().toISOString(),
  };
  if (cfg.assign_to) {
    convUpdate.assigned_agent_id = cfg.assign_to;
    // That person owns the conversation now: no flow starts until they
    // resolve it or hand it back.
    convUpdate.automation_held = true;
  }
  if (run.conversation_id) {
    await db
      .from("conversations")
      .update(convUpdate)
      .eq("id", run.conversation_id);
  }
  await logEvent(db, run.id, "handoff", node.node_key, {
    note: cfg.note ?? null,
    assigned_to: cfg.assign_to ?? null,
  });
  await endRun(db, run.id, "handed_off", "handoff_node");
}

/** The flow cannot go on by itself: the conversation waits for a person. */
async function handToTeam(
  db: AdminClient,
  run: FlowRunRow,
  nodeKey: string | null,
  reason: string,
): Promise<void> {
  if (run.conversation_id) {
    await db
      .from("conversations")
      .update({ status: "pending", updated_at: new Date().toISOString() })
      .eq("id", run.conversation_id);
  }
  await logEvent(db, run.id, "handoff", nodeKey, { reason });
  await endRun(db, run.id, "handed_off", reason);
}

/**
 * Resolve a condition node's subject value from DB / run state, then
 * call the pure `evaluateConditionPredicate`. Splits out so the
 * predicate itself stays unit-testable without a Supabase mock.
 *
 * Subject sources:
 *   - `var` → `flow_runs.vars[subject_key]` (captured by collect_input
 *     or http_fetch in v2).
 *   - `tag` → present iff `contact_tags(contact_id, tag_id)` exists.
 *     `subject_key` IS the tag UUID; the SELECT returns 1 row or 0.
 *   - `instagram_follows` → asked to Instagram at that moment.
 *   - `contact_field` → one of name/email/phone/company on `contacts`.
 */
async function evaluateConditionNode(
  db: AdminClient,
  run: FlowRunRow,
  cfg: ConditionNodeConfig,
): Promise<boolean> {
  if (cfg.subject === "instagram_follows") {
    if (run.channel !== "instagram") throw new Error("only on Instagram");
    return followsOnInstagram(run.account_id, run.contact_id!);
  }
  let subjectValue: string | undefined;
  if (cfg.subject === "var") {
    const v = run.vars[cfg.subject_key];
    subjectValue = typeof v === "string" ? v : v === undefined ? undefined : String(v);
  } else if (cfg.subject === "tag") {
    const { count } = await db
      .from("contact_tags")
      .select("contact_id", { count: "exact", head: true })
      .eq("contact_id", run.contact_id!)
      .eq("tag_id", cfg.subject_key);
    // For tags, "present" really is the only meaningful test — the
    // `present`/`absent` operators are the natural fit. equals/contains
    // against a tag UUID would still work mechanically (compare its
    // existence to the value).
    subjectValue = (count ?? 0) > 0 ? cfg.subject_key : undefined;
  } else {
    const ALLOWED = ["name", "email", "phone", "company"] as const;
    type AllowedField = (typeof ALLOWED)[number];
    if (!ALLOWED.includes(cfg.subject_key as AllowedField)) {
      throw new Error(`unsupported contact_field: ${cfg.subject_key}`);
    }
    const { data } = await db
      .from("contacts")
      .select(cfg.subject_key)
      .eq("id", run.contact_id!)
      .maybeSingle();
    const raw = (data as Record<string, unknown> | null)?.[cfg.subject_key];
    subjectValue = typeof raw === "string" && raw.length > 0 ? raw : undefined;
  }
  return evaluateConditionPredicate({
    operator: cfg.operator,
    subjectValue,
    configValue: cfg.value,
  });
}

/**
 * Tiny `{{vars.foo}}` interpolation. Used by send_message + collect_input
 * prompt text so a captured `name` can show up in the next prompt
 * ("Thanks {{vars.name}}, what's your email?"). Missing vars render as
 * empty string — the same behavior as the automations engine.
 */
function interpolateVars(template: string, vars: Record<string, unknown>): string {
  if (!template) return "";
  return template.replace(/\{\{vars\.([a-zA-Z0-9_]+)\}\}/g, (_, key) => {
    const v = vars[key];
    return v === undefined || v === null ? "" : String(v);
  });
}

async function endRun(
  db: AdminClient,
  runId: string,
  status: "completed" | "handed_off" | "timed_out" | "failed",
  reason: string,
): Promise<void> {
  await db
    .from("flow_runs")
    .update({
      status,
      ended_at: new Date().toISOString(),
      end_reason: reason,
    })
    .eq("id", runId)
    // Someone may have stepped in meanwhile; keep that on record.
    .eq("status", "active");
}

// ============================================================
// The synchronous advance loop. Walks through auto-advance nodes
// until it hits one that suspends (send_buttons/send_list) or
// terminates (handoff/end). Each suspending node persists the
// new current_node_key before returning.
// ============================================================

const SENDS_TO_CUSTOMER = new Set([
  "send_message",
  "send_media",
  "send_buttons",
  "send_list",
  "collect_input",
  "message",
  "ai",
]);

/** A flow that loops through a wait would otherwise message someone forever. */
const MAX_WAITS_PER_RUN = 50;
/** Flows that start each other, without the person writing in between. */
const MAX_HOPS = 10;
/** Shorter waits do not depend on the clock, which only runs once a minute. */
const INLINE_WAIT_SECONDS = 15;

async function parkInWait(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowGraphNode,
): Promise<{ outcome: "advanced" | "completed" | "go_on" }> {
  const cfg = node.config as Partial<WaitNodeConfig>;
  const now = Date.now();
  const byField = cfg.mode === "date" && cfg.date?.source === "custom_field" && cfg.date.field_id;
  const end = waitEnd(cfg, now, byField ? await fieldValue(db, run, byField) : undefined);
  // The date passed, or the contact has none.
  if (end !== null && end <= now) return { outcome: "go_on" };
  const reason =
    end === null
      ? "invalid_wait"
      : (run.wait_count ?? 0) >= MAX_WAITS_PER_RUN
        ? "too_many_waits"
        : null;
  if (end === null || reason) {
    await logEvent(db, run.id, "error", node.node_key, { reason });
    await endRun(db, run.id, "failed", reason ?? "invalid_wait");
    return { outcome: "completed" };
  }
  const resumeAt = new Date(end).toISOString();
  const { data: parked, error } = await db.rpc("schedule_flow_wait", {
    p_run_id: run.id,
    p_expected_key: run.current_node_key,
    p_node_key: node.node_key,
    p_run_at: resumeAt,
  });
  if (error) {
    await logEvent(db, run.id, "error", node.node_key, {
      reason: "wait_not_scheduled",
      detail: error.message,
    });
    await endRun(db, run.id, "failed", "wait_not_scheduled");
    return { outcome: "completed" };
  }
  // FALSE: a person stepped in, or a parallel delivery already moved the run.
  if (parked === true) {
    await logEvent(db, run.id, "waiting", node.node_key, { resume_at: resumeAt });
    await waitHere(db, run, { flow_run_id: run.id, node_key: node.node_key, run_at: resumeAt });
  }
  return { outcome: "advanced" };
}

/** A wait of seconds is kept right here. The scheduled job stays as the safety net. */
async function waitHere(db: AdminClient, run: FlowRunRow, job: { flow_run_id: string; node_key: string; run_at: string }): Promise<void> {
  const spent = (run.spent ??= { messages: 0, seconds: 0 });
  const seconds = Math.max(0, (new Date(job.run_at).getTime() - Date.now()) / 1000);
  if (seconds > Math.min(INLINE_WAIT_SECONDS, MAX_PAUSE_PER_ANSWER - spent.seconds)) return;
  spent.seconds += seconds;
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  const jobs = () => db.from("flow_jobs");
  const { data: taken } = await jobs()
    .update({ status: "running", locked_at: new Date().toISOString() })
    .eq("flow_run_id", job.flow_run_id).eq("node_key", job.node_key).eq("status", "pending").select("id");
  const id = (taken as { id: string }[] | null)?.[0]?.id;
  if (!id) return;
  try {
    const outcome = await resumeWaitingRun(db, job, spent);
    await jobs().update({ status: outcome === "resumed" ? "done" : "canceled", finished_at: new Date().toISOString() }).eq("id", id);
  } catch {
    // Nothing was sent yet: the clock tries again.
    await jobs().update({ status: "pending", locked_at: null }).eq("id", id);
  }
}

/** Otherwise the run would stay open and swallow the person's next messages. */
async function failSend(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowGraphNode,
  err: unknown,
): Promise<void> {
  await logEvent(db, run.id, "error", node.node_key, {
    reason: "send_options_failed",
    detail: err instanceof Error ? err.message : String(err),
  });
  await endRun(db, run.id, "failed", "send_options_failed");
}

type Advance = { outcome: "advanced" | "completed" | "handed_off" };

async function advanceFromNodeKey(
  db: AdminClient,
  run: FlowRunRow,
  startNodeKey: string,
  nodes: Map<string, FlowGraphNode>,
  // A reply always opens the window; only a resumed wait can find it closed.
  windowOpen = true,
): Promise<Advance> {
  let currentKey: string | null = startNodeKey;
  // Defensive cap — if a flow has a cycle (which the validator
  // SHOULD catch but doesn't yet in v1), we bail rather than loop.
  for (let safety = 0; safety < 64; safety += 1) {
    if (!currentKey) {
      await logEvent(db, run.id, "error", null, {
        reason: "next_node_key was null mid-advance",
      });
      await endRun(db, run.id, "failed", "missing_next_node");
      return { outcome: "completed" };
    }
    const node: FlowGraphNode | null = nodes.get(currentKey) ?? null;
    if (!node) {
      await logEvent(db, run.id, "error", currentKey, {
        reason: "node_not_found",
      });
      await endRun(db, run.id, "failed", "node_not_found");
      return { outcome: "completed" };
    }
    await logEvent(db, run.id, "node_entered", node.node_key, {
      node_type: node.node_type,
    });

    if (SENDS_TO_CUSTOMER.has(node.node_type) && !(await canStillSend(db, run))) {
      return { outcome: "advanced" };
    }
    if (SENDS_TO_CUSTOMER.has(node.node_type) && !windowOpen) {
      await logEvent(db, run.id, "error", node.node_key, {
        reason: "reply_window_closed",
      });
      await endRun(db, run.id, "failed", "reply_window_closed");
      return { outcome: "completed" };
    }

    if (node.node_type === "start") {
      currentKey = (node.config as unknown as StartNodeConfig).next_node_key;
      continue;
    }
    if (node.node_type === "send_message") {
      const cfg = node.config as unknown as SendMessageNodeConfig;
      try {
        const { whatsapp_message_id } = await sendText(run, interpolateVars(cfg.text, run.vars));
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "send_message",
          whatsapp_message_id,
        });
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "send_text_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "send_text_failed");
        return { outcome: "completed" };
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_media") {
      const cfg = node.config as unknown as SendMediaNodeConfig;
      try {
        const send =
          run.channel === "instagram" ? sendFlowMedia : engineSendMedia;
        const { whatsapp_message_id } = await send({
          accountId: run.account_id,
    userId: run.user_id,
          conversationId: run.conversation_id!,
          contactId: run.contact_id!,
          kind: cfg.media_type,
          link: cfg.media_url,
          caption: cfg.caption
            ? interpolateVars(cfg.caption, run.vars)
            : undefined,
          filename: cfg.filename,
        });
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "send_media",
          media_type: cfg.media_type,
          whatsapp_message_id,
        });
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "send_media_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "send_media_failed");
        return { outcome: "completed" };
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "collect_input") {
      // Send the prompt and suspend. Customer's next TEXT reply will
      // wake us up via handleReplyForActiveRun's collect_input branch.
      const cfg = node.config as unknown as CollectInputNodeConfig;
      try {
        const { whatsapp_message_id } = await sendText(run, interpolateVars(cfg.prompt_text, run.vars));
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "collect_input",
          whatsapp_message_id,
        });
        const { data: msg } = await db
          .from("messages")
          .select("id")
          .eq("message_id", whatsapp_message_id)
          .maybeSingle();
        await db
          .from("flow_runs")
          .update({
            last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
          })
          .eq("id", run.id);
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "collect_input_prompt_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "collect_input_prompt_failed");
        return { outcome: "completed" };
      }
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "condition") {
      const cfg = node.config as unknown as ConditionNodeConfig;
      const several = Array.isArray(node.config.conditions);
      let branch: "true" | "false";
      try {
        branch = (await (several
          ? meetsConditions(db, run, stepConditions(node.config), windowOpen, () => lastCustomerMessageAt(db, run.conversation_id))
          : evaluateConditionNode(db, run, cfg)))
          ? "true"
          : "false";
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "condition_evaluation_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        if (cfg.subject === "instagram_follows" || err instanceof ProfileUnknownError) {
          // Instagram did not say. Letting the person through or blocking
          // them would be a guess, so the team takes over.
          await handToTeam(db, run, node.node_key, "follow_check_failed");
          return { outcome: "handed_off" };
        }
        await endRun(db, run.id, "failed", "condition_evaluation_failed");
        return { outcome: "completed" };
      }
      currentKey =
        branch === "true" ? cfg.true_next : cfg.false_next;
      await logEvent(db, run.id, "node_entered", node.node_key, {
        condition_result: branch,
        advancing_to: currentKey,
      });
      continue;
    }
    if (node.node_type === "set_tag") {
      const cfg = node.config as unknown as SetTagNodeConfig;
      await changeTag(db, run, node.node_key, cfg);
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "actions") {
      const { actions, next_node_key: next } = actionsOf(node.config);
      for (const action of actions) {
        if (!(await canStillSend(db, run))) return { outcome: "advanced" };
        const stops = action.kind === "pause_bot";
        // First, so the pause does not look like someone of the team stepping in.
        if (stops) await finishRun(db, run, node.node_key, "bot_paused");
        try {
          await runAction(db, run, action);
          await logEvent(db, run.id, "node_entered", node.node_key, { action: action.kind });
        } catch (err) {
          // One that failed does not leave the person halfway.
          await logEvent(db, run.id, "error", node.node_key, {
            reason: "action_failed", action: action.kind, detail: err instanceof Error ? err.message : String(err),
          });
        }
        if (stops) return { outcome: "completed" };
      }
      if (!next) return finishRun(db, run, node.node_key);
      currentKey = next;
      continue;
    }
    if (node.node_type === "randomizer") {
      const { paths, every_time } = randomizerOf(node.config);
      const path = pickPath(paths, every_time ? Math.random() * 100 : steadyRoll(`${run.contact_id}:${run.flow_id}:${node.node_key}`));
      await logEvent(db, run.id, "node_entered", node.node_key, { random_path: path ? pathName(paths.indexOf(path)) : null });
      if (!path?.next_node_key) return finishRun(db, run, node.node_key);
      currentKey = path.next_node_key;
      continue;
    }
    if (node.node_type === "start_flow") {
      return startOtherFlow(db, run, node, windowOpen);
    }
    if (node.node_type === "ai") {
      if (!(await moveBlock(db, run, node.node_key, "thinking:0"))) return { outcome: "advanced" };
      return talkWithAi(db, run, node, nodes, 0);
    }
    if (node.node_type === "message") {
      if (!(await moveBlock(db, run, node.node_key, "sending"))) return { outcome: "advanced" };
      const sent = await sendMessageBlocks(db, run, node, 0);
      if (sent !== "next") return { outcome: sent };
      currentKey = messageOf(node.config).next_node_key;
      if (!currentKey) return finishRun(db, run, node.node_key);
      continue;
    }
    if (node.node_type === "wait") {
      const parked = await parkInWait(db, run, node);
      if (parked.outcome !== "go_on") return { outcome: parked.outcome };
      currentKey = (node.config as Partial<WaitNodeConfig>).next_node_key ?? null;
      continue;
    }
    if (node.node_type === "send_buttons") {
      try {
        await sendButtonsAndSuspend(db, run, node);
      } catch (err) {
        await failSend(db, run, node, err);
        return { outcome: "completed" };
      }
      // Persist the new current_node_key via optimistic UPDATE.
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "send_list") {
      try {
        await sendListAndSuspend(db, run, node);
      } catch (err) {
        await failSend(db, run, node, err);
        return { outcome: "completed" };
      }
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "handoff") {
      await executeHandoff(db, run, node);
      return { outcome: "handed_off" };
    }
    if (node.node_type === "end") {
      await logEvent(db, run.id, "completed", node.node_key);
      await endRun(db, run.id, "completed", "end_node");
      return { outcome: "completed" };
    }
    // Unknown node type — shouldn't happen given the CHECK constraint.
    await logEvent(db, run.id, "error", node.node_key, {
      reason: `unknown_node_type:${node.node_type}`,
    });
    await endRun(db, run.id, "failed", "unknown_node_type");
    return { outcome: "completed" };
  }
  // Safety break — log + fail.
  await logEvent(db, run.id, "error", currentKey, {
    reason: "advance_loop_safety_break",
  });
  await endRun(db, run.id, "failed", "advance_loop_overflow");
  return { outcome: "completed" };
}

/** A tag that could not be written does not leave the person halfway. */
async function changeTag(db: AdminClient, run: FlowRunRow, nodeKey: string, cfg: Pick<SetTagNodeConfig, "mode" | "tag_id">): Promise<void> {
  try {
    if (cfg.mode === "add") {
      await addContactTagAndDispatch({
        db,
        accountId: run.account_id,
        contactId: run.contact_id!,
        tagId: cfg.tag_id,
        context: {
          conversation_id: run.conversation_id ?? undefined,
          vars: run.vars,
        },
      });
    } else {
      await removeContactTag(db, {
        accountId: run.account_id,
        contactId: run.contact_id!,
        tagId: cfg.tag_id,
      });
    }
  } catch (err) {
    await logEvent(db, run.id, "error", nodeKey, {
      reason: "set_tag_failed",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

// ============================================================
// Message step: several contents in one block (./message.ts).
//
// `flow_runs.block_state` says where the person is inside it. Every change
// asks for the state read before, so two answers at once move the run once,
// and a tap during a long message stops the rest of it.
// ============================================================

/** Together with the pauses, keeps one answer well inside the time of the server. */
const MAX_SENDS_PER_ANSWER = 40;
/** Work of the clock shares one minute with everyone's: half of the pauses. */
const IN_BACKGROUND = () => ({ messages: 0, seconds: 10 });
/** The server never works this long: whoever was sending died on the way. */
const SENDING_STALE_MS = 3 * 60_000;

const finishRun = async (db: AdminClient, run: FlowRunRow, nodeKey: string, reason = "end_node") => {
  await logEvent(db, run.id, "completed", nodeKey);
  await endRun(db, run.id, "completed", reason);
  return { outcome: "completed" as const };
};

/** FALSE when the run is no longer where it was read. */
async function moveBlock(db: AdminClient, run: FlowRunRow, nodeKey: string, state: "sending" | "choice" | `${"thinking" | "ai"}:${number}`, patch: Record<string, unknown> = {}): Promise<boolean> {
  const next = `${state}:${crypto.randomUUID()}`;
  let query = db
    .from("flow_runs")
    .update({ ...patch, current_node_key: nodeKey, block_state: next, reprompt_count: 0, last_advanced_at: new Date().toISOString() })
    .eq("id", run.id)
    .eq("status", "active");
  query = run.current_node_key === null ? query.is("current_node_key", null) : query.eq("current_node_key", run.current_node_key);
  query = run.block_state ? query.eq("block_state", run.block_state) : query.is("block_state", null);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return false;
  if (run.block_state?.startsWith("question:")) {
    // Answered: its deadline no longer matters.
    await db.from("flow_jobs").update({ status: "canceled", finished_at: new Date().toISOString() })
      .eq("flow_run_id", run.id).eq("status", "pending");
  }
  Object.assign(run, patch, { current_node_key: nodeKey, block_state: next, reprompt_count: 0 });
  return true;
}

/** Sends from one content on, until it has to wait. "next": nothing left to wait for. */
async function sendMessageBlocks(
  db: AdminClient, run: FlowRunRow, node: FlowGraphNode, from: number,
): Promise<"next" | "advanced" | "completed"> {
  const config = messageOf(node.config);
  const spent = (run.spent ??= { messages: 0, seconds: 0 });
  try {
    for (const [index, block] of config.blocks.entries()) {
      if (index < from) continue;
      if (block.kind === "delay") {
        const seconds = Math.min(Number(block.seconds) || 0, MAX_PAUSE_PER_ANSWER - spent.seconds);
        spent.seconds += Math.max(0, seconds);
        if (seconds > 0) await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        continue;
      }
      if (!(await canStillSend(db, run))) return "advanced";
      if (spent.messages >= MAX_SENDS_PER_ANSWER) throw new Error("too_many_messages");
      if (block.kind === "question") {
        // Waits before asking: the answer can arrive before the send returns.
        const state = `question:${block.id}:${crypto.randomUUID()}`;
        const until = new Date(Date.now() + (waitDurationMs(block.timeout ?? {}) ?? 30 * 60_000)).toISOString();
        const { data: waiting, error } = await db.rpc("schedule_flow_question", {
          p_run_id: run.id, p_node_key: node.node_key, p_expected: run.block_state, p_state: state, p_run_at: until,
        });
        if (error) throw new Error(error.message);
        if (waiting !== true) return "advanced";
        run.block_state = state;
      }
      const last = index === config.blocks.length - 1;
      const sent = await sendBlock(db, run, block, last ? config.quick_replies : []);
      spent.messages += 1;
      if (sent) {
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "message", content: block.kind, whatsapp_message_id: sent.whatsapp_message_id,
        });
      }
      if (block.kind === "question") {
        await rememberPrompt(db, run, sent?.whatsapp_message_id);
        return "advanced";
      }
      if (last && waitsForChoice(config)) await rememberPrompt(db, run, sent?.whatsapp_message_id);
    }
  } catch (err) {
    await logEvent(db, run.id, "error", node.node_key, {
      reason: "send_message_failed",
      detail: err instanceof Error ? err.message : String(err),
    });
    await endRun(db, run.id, "failed", "send_message_failed");
    return "completed";
  }
  if (!waitsForChoice(config)) return (await canStillSend(db, run)) ? "next" : "advanced";
  await moveBlock(db, run, node.node_key, "choice");
  return "advanced";
}

/** So the conversation can quote what the person is answering. */
async function rememberPrompt(db: AdminClient, run: FlowRunRow, messageId: string | undefined): Promise<void> {
  if (!messageId) return;
  const { data } = await db.from("messages").select("id").eq("message_id", messageId).limit(1);
  await db.from("flow_runs").update({ last_prompt_message_id: (data as { id: string }[] | null)?.[0]?.id ?? null }).eq("id", run.id);
}

/** Null: the message was not for this step, and the usual policy decides. */
async function answerMessageStep(
  db: AdminClient, run: FlowRunRow, node: FlowGraphNode, message: ParsedInbound, nodes: Map<string, FlowGraphNode>,
): Promise<DispatchInboundResult | null> {
  const config = messageOf(node.config);
  const text = message.kind === "text" ? message.text : message.reply_title;
  const tapped = message.kind === "interactive_reply" ? message.reply_id : undefined;
  const result = (outcome: DispatchInboundResult["outcome"]) => ({ consumed: true, flow_run_id: run.id, outcome });
  const go = async (next: string) =>
    result(next ? (await advanceFromNodeKey(db, run, next, nodes)).outcome : (await finishRun(db, run, node.node_key)).outcome);

  const [state, blockId] = (run.block_state ?? "").split(":");
  const at = state === "question" ? config.blocks.findIndex(({ id, kind }) => id === blockId && kind === "question") : -1;
  const question = at >= 0 ? (config.blocks[at] as QuestionBlock) : null;

  // A button above keeps working while the message goes on or a question waits.
  const choice = tapped || !question ? matchOption(choicesOf(config), { id: tapped, text }) : undefined;
  if (choice) {
    if (!(await moveBlock(db, run, node.node_key, "sending"))) return result("duplicate_inbound_ignored");
    return go(choice.next_node_key);
  }
  if (state === "sending") return { consumed: false, flow_run_id: run.id, outcome: "waiting" };
  if (!question) return null;

  const option = question.answer === "choice" ? matchOption(question.options, { id: tapped, text }) : undefined;
  const value = question.answer === "choice"
    ? option?.title ?? null
    : tapped ? null : await answerValue(db, run, question, text, message.meta_message_id);
  if (value !== null) {
    const vars = question.var_key ? { ...run.vars, [question.var_key]: value } : run.vars;
    if (!(await moveBlock(db, run, node.node_key, "sending", { vars }))) return result("duplicate_inbound_ignored");
    await logEvent(db, run.id, "node_entered", node.node_key, { captured_key: question.var_key || question.id, captured_length: value.length });
    try {
      await saveAnswer(db, run, question, value);
    } catch (err) {
      await logEvent(db, run.id, "error", node.node_key, {
        reason: "answer_not_saved", detail: err instanceof Error ? err.message : String(err),
      });
    }
    for (const action of question.actions ?? []) await changeTag(db, run, node.node_key, action);
    const sent = await sendMessageBlocks(db, run, node, at + 1);
    return sent === "next" ? go(config.next_node_key) : result(sent);
  }

  const { data: counted, error } = await db.from("flow_runs").update({ reprompt_count: run.reprompt_count + 1 })
    .eq("id", run.id).eq("status", "active").eq("block_state", run.block_state!).eq("reprompt_count", run.reprompt_count).select("id");
  if (error) throw new Error(error.message);
  if (!counted?.length) return result("duplicate_inbound_ignored");
  const retry = run.reprompt_count < question.retries;
  await logEvent(db, run.id, "fallback_fired", node.node_key, { action: retry ? "reprompt" : "invalid_answers", reprompt_count: run.reprompt_count + 1 });
  if (retry) {
    try {
      if (await canStillSend(db, run)) await sendQuestion(db, run, question, retryText(question));
    } catch (err) {
      await logEvent(db, run.id, "error", node.node_key, {
        reason: "reprompt_send_failed", detail: err instanceof Error ? err.message : String(err),
      });
    }
    return result("fallback_fired");
  }
  if (!(await moveBlock(db, run, node.node_key, "sending"))) return result("duplicate_inbound_ignored");
  if (question.no_answer_next) return go(question.no_answer_next);
  await handToTeam(db, run, node.node_key, "invalid_answers");
  return result("handed_off");
}

// ============================================================
// Etapa de IA. `block_state` is "thinking:<answers>:…" while the AI writes
// and "ai:<answers>:…" while the person is expected to answer.
// ============================================================

/** Someone who writes several short messages gets one answer to all of them. */
const MAX_REWRITES = 2;
const REWRITE_WITHIN_MS = 20_000;

async function countCustomerMessages(db: AdminClient, run: FlowRunRow): Promise<number> {
  const { count, error } = await db.from("messages").select("id", { count: "exact", head: true })
    .eq("conversation_id", run.conversation_id!).eq("sender_type", "customer");
  if (error) throw new Error(error.message);
  return count ?? 0;
}

function fitsChannel(run: FlowRunRow, text: string): string {
  const limit = run.channel === "instagram" ? INSTAGRAM_TEXT_BYTES : 4000;
  let fits = text;
  while (textBytes(fits) > limit) fits = fits.slice(0, -Math.max(1, Math.ceil((textBytes(fits) - limit) / 4)));
  return fits;
}

/** The run is already in "thinking". `received`: see aiTurn. */
async function talkWithAi(
  db: AdminClient, run: FlowRunRow, node: FlowGraphNode, nodes: Map<string, FlowGraphNode>, answers: number, received?: string,
): Promise<Advance> {
  const step = aiStepOf(node.config);
  const spent = (run.spent ??= { messages: 0, seconds: 0 });
  const started = Date.now();
  const leave = async (exit: "done" | "failed", reason: string): Promise<Advance> => {
    await logEvent(db, run.id, "node_entered", node.node_key, { ai_result: exit, reason });
    const next = exit === "done" ? step.done_next : step.failed_next;
    if (next) return advanceFromNodeKey(db, run, next, nodes);
    if (exit === "done") return finishRun(db, run, node.node_key);
    await handToTeam(db, run, node.node_key, reason);
    return { outcome: "handed_off" };
  };
  const rewrite = (times: number) => times < MAX_REWRITES && Date.now() - started < REWRITE_WITHIN_MS;

  for (let rewrites = 0; ; ) {
    let turn;
    let seen: number;
    try {
      if (spent.messages >= MAX_SENDS_PER_ANSWER) throw new Error("too_many_messages");
      seen = await countCustomerMessages(db, run);
      turn = await aiTurn(db, run, step, received);
      if (rewrite(rewrites) && (await countCustomerMessages(db, run)) > seen) {
        rewrites += 1;
        // What was written meanwhile is already in the conversation.
        received = undefined;
        continue;
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      await logEvent(db, run.id, "error", node.node_key, { reason: "ai_failed", detail });
      if (!(await canStillSend(db, run))) return { outcome: "advanced" };
      return leave("failed", detail === "ai_off" ? "ai_off" : "ai_failed");
    }
    // Someone of the team stepped in while the AI was writing.
    if (!(await canStillSend(db, run))) return { outcome: "advanced" };

    if (turn.found.size > 0) {
      const vars = { ...run.vars };
      for (const item of step.collect) if (turn.found.has(item.id)) vars[collectKey(item)] = turn.found.get(item.id);
      const { error } = await db.from("flow_runs").update({ vars }).eq("id", run.id).eq("status", "active");
      if (!error) run.vars = vars;
      for (const { id, save_to } of step.collect) {
        const value = turn.found.get(id);
        if (!value || !save_to?.key) continue;
        await saveField(db, run, save_to, value).catch((err) => logEvent(db, run.id, "error", node.node_key, {
          reason: "answer_not_saved", detail: err instanceof Error ? err.message : String(err),
        }));
      }
    }
    if (turn.message) {
      try {
        const { whatsapp_message_id } = await sendText(run, fitsChannel(run, turn.message), true);
        spent.messages += 1;
        await logEvent(db, run.id, "message_sent", node.node_key, { node_type: "ai", whatsapp_message_id });
      } catch (err) {
        await failSend(db, run, node, err);
        return { outcome: "completed" };
      }
    }
    if (turn.status !== "going") return leave(turn.status, turn.status === "done" ? "goal_reached" : "ai_gave_up");
    answers += 1;
    if (answers >= step.max_replies) return leave("failed", "ai_reply_limit");
    if (!(await moveBlock(db, run, node.node_key, `ai:${answers}`))) return { outcome: "advanced" };
    // Written while the answer was going out: nobody else will read it.
    if (!rewrite(rewrites) || (await countCustomerMessages(db, run)) <= seen) return { outcome: "advanced" };
    if (!(await moveBlock(db, run, node.node_key, `thinking:${answers}`))) return { outcome: "advanced" };
    rewrites += 1;
    received = undefined;
  }
}

// ============================================================
// Iniciar outra automação
// ============================================================

async function startOtherFlow(db: AdminClient, run: FlowRunRow, node: FlowGraphNode, windowOpen: boolean): Promise<Advance> {
  if (!(await canStillSend(db, run))) return { outcome: "advanced" };
  const { data, error } = await db.from("flows").select("*")
    .eq("id", String(node.config.flow_id ?? "")).eq("account_id", run.account_id).eq("status", "active").maybeSingle();
  const target = data as FlowRow | null;
  if (error || !target?.entry_node_id || (target.channel ?? "whatsapp") !== (run.channel ?? "whatsapp")) {
    await handToTeam(db, run, node.node_key, "flow_not_active");
    return { outcome: "handed_off" };
  }
  const last = await lastCustomerMessageAt(db, run.conversation_id);
  const hops = last !== null && last > new Date(run.started_at).getTime() ? 0 : (run.hops ?? 0) + 1;
  if (hops > MAX_HOPS) {
    await logEvent(db, run.id, "error", node.node_key, { reason: "flow_loop" });
    await endRun(db, run.id, "failed", "flow_loop");
    return { outcome: "completed" };
  }
  let version: FlowVersionRow | null = null;
  if (target.published_version_id) {
    const { data: row, error: versionError } = await db.from("flow_versions")
      .select("id, trigger_type, trigger_config, triggers, entry_node_id, fallback_policy, nodes")
      .eq("id", target.published_version_id).maybeSingle();
    if (versionError || !row) throw new Error(`flow version unavailable: ${versionError?.message ?? target.published_version_id}`);
    version = row as FlowVersionRow;
  }
  await finishRun(db, run, node.node_key, "moved_to_flow");
  const { outcome } = await startNewRun(
    db, version ? { ...target, entry_node_id: version.entry_node_id } : target, version,
    { contactId: run.contact_id!, conversationId: run.conversation_id, message: { meta_message_id: `flow:${run.id}` } },
    version ? nodeMap(version.nodes) : await loadAllNodes(db, target.id), run.comment, undefined, windowOpen,
    { vars: run.vars, hops, spent: run.spent },
  );
  return { outcome: outcome === "completed" || outcome === "handed_off" ? outcome : "advanced" };
}

/** Sends again the last content the person can tap. */
async function repeatChoices(db: AdminClient, run: FlowRunRow, node: FlowGraphNode): Promise<void> {
  const { blocks, quick_replies } = messageOf(node.config);
  const block = quick_replies.length > 0
    ? blocks.at(-1)
    : blocks.findLast((item) => buttonsOf(item).some(({ action }) => action === "step"));
  if (!block || block.kind === "delay" || !(await canStillSend(db, run))) return;
  try {
    const sent = await sendBlock(db, run, block, quick_replies);
    await rememberPrompt(db, run, sent?.whatsapp_message_id);
  } catch (err) {
    await logEvent(db, run.id, "error", node.node_key, {
      reason: "reprompt_send_failed", detail: err instanceof Error ? err.message : String(err),
    });
  }
}

/** The deadline of a question passed. Same rules of resumeWaitingRun about trying again. */
export async function endUnansweredQuestion(
  db: AdminClient,
  job: { flow_run_id: string; node_key: string; run_at: string; block_state: string },
): Promise<"resumed" | "skipped"> {
  const { data, error } = await db.from("flow_runs").select("*").eq("id", job.flow_run_id).maybeSingle();
  if (error) throw new Error(error.message);
  const run = data as FlowRunRow | null;
  if (!run || run.status !== "active" || run.current_node_key !== job.node_key || run.block_state !== job.block_state) return "skipped";
  const nodes = await loadRunNodes(db, run);
  const lastInbound = await lastCustomerMessageAt(db, run.conversation_id);
  if (!(await moveBlock(db, run, job.node_key, "sending"))) return "skipped";
  run.spent = IN_BACKGROUND();
  try {
    const question = messageOf(nodes.get(job.node_key)?.config ?? {}).blocks.find(({ id }) => id === job.block_state.split(":")[1]);
    const next = question?.kind === "question" ? question.no_answer_next : "";
    await logEvent(db, run.id, "timeout", job.node_key, { reason: "no_answer" });
    if (!next || Date.now() - new Date(job.run_at).getTime() > MAX_LATE_MS) {
      await endRun(db, run.id, "timed_out", "no_answer");
      return "resumed";
    }
    await advanceFromNodeKey(db, run, next, nodes, lastInbound !== null && Date.now() - lastInbound < REPLY_WINDOW_MS);
  } catch (err) {
    await logEvent(db, run.id, "error", job.node_key, {
      reason: "resume_failed", detail: err instanceof Error ? err.message : String(err),
    });
    await endRun(db, run.id, "failed", "resume_failed");
  }
  return "resumed";
}

/**
 * Optimistic UPDATE — only advance current_node_key when it matches
 * the value we read at the top of dispatch. If another webhook beat
 * us, the row's pointer has already moved and our UPDATE returns
 * zero rows; we treat that as a no-op and let the other run continue.
 */
async function advanceCurrentNodeKey(
  db: AdminClient,
  runId: string,
  expectedOldKey: string | null,
  newKey: string,
): Promise<boolean> {
  // PostgREST: when expectedOldKey is null we can't `.eq` (would match
  // any row); use `.is('current_node_key', null)` instead.
  let q = db
    .from("flow_runs")
    .update({
      current_node_key: newKey,
      block_state: null,
      last_advanced_at: new Date().toISOString(),
    })
    .eq("id", runId)
    .eq("status", "active");
  if (expectedOldKey === null) {
    q = q.is("current_node_key", null);
  } else {
    q = q.eq("current_node_key", expectedOldKey);
  }
  const { data, error } = await q.select("id");
  if (error) {
    console.error("[flows] advanceCurrentNodeKey error:", error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

// ============================================================
// Public entry point — the webhook calls this on every inbound.
// ============================================================

export async function dispatchInboundToFlows(
  input: DispatchInboundInput & { isFirstInboundMessage: boolean },
): Promise<DispatchInboundResult> {
  const db = supabaseAdmin();
  try {
    // A person is answering: the bot stays out, both for new flows and for
    // the one in progress.
    const { data: conversation, error: conversationError } = await db
      .from("conversations")
      .select("automation_held, automation_paused_until")
      .eq("id", input.conversationId)
      .eq("account_id", input.accountId)
      .maybeSingle();
    if (conversationError) {
      console.error("[flows] automation state error:", conversationError.message);
    } else if (automationStatus(conversation) !== "active") {
      return { consumed: false, outcome: "human_in_charge" };
    }

    let activeRun = await loadActiveRunForContact(
      db,
      input.accountId,
      input.contactId,
    );
    const sending = activeRun?.block_state?.startsWith("sending:");
    const thinking = activeRun?.block_state?.startsWith("thinking:");
    if (activeRun && (sending || thinking) && Date.now() - new Date(activeRun.last_advanced_at).getTime() > SENDING_STALE_MS) {
      await logEvent(db, activeRun.id, "error", activeRun.current_node_key, { reason: "interrupted" });
      await endRun(db, activeRun.id, "failed", "interrupted");
      activeRun = null;
    }

    // The person is in a flow of another channel: this message is not its answer.
    if (
      activeRun?.conversation_id &&
      activeRun.conversation_id !== input.conversationId
    ) {
      return { consumed: false, outcome: "no_match" };
    }

    // Idempotency — only matters if there's already a run for this
    // contact. For new runs, the partial unique index catches duplicate
    // starts at INSERT time.
    if (activeRun) {
      const dupe = await isDuplicateInbound(
        db,
        input.accountId,
        input.contactId,
        input.message.meta_message_id,
      );
      if (dupe) {
        return {
          consumed: true,
          flow_run_id: activeRun.id,
          outcome: "duplicate_inbound_ignored",
        };
      }
      // Opening the conversation by a link is not an answer.
      if (input.message.kind === "text" && input.message.opened) {
        return { consumed: false, flow_run_id: activeRun.id, outcome: "waiting" };
      }
      // Written while the message was still going out: nothing was asked yet.
      if (sending && input.message.kind === "text") {
        return { consumed: false, flow_run_id: activeRun.id, outcome: "waiting" };
      }
      // The AI is writing: it reads this one before it answers.
      if (thinking) {
        await logEvent(db, activeRun.id, "reply_received", activeRun.current_node_key, { meta_message_id: input.message.meta_message_id });
        return { consumed: true, flow_run_id: activeRun.id, outcome: "waiting" };
      }
      // One SELECT for the whole flow's nodes — advance loop is now
      // in-memory. See loadAllNodes.
      const nodes = await loadRunNodes(db, activeRun);
      // Not a question, so there is nothing to answer. Automations and the AI
      // may still react to the message.
      if (
        activeRun.resume_at ||
        (activeRun.current_node_key &&
          isTimed(nodes.get(activeRun.current_node_key)?.node_type ?? ""))
      ) {
        return { consumed: false, flow_run_id: activeRun.id, outcome: "waiting" };
      }
      return handleReplyForActiveRun(db, activeRun, input.message, nodes);
    }

    // No active run → look for a flow whose entry trigger matches.
    const channel = input.channel ?? "whatsapp";
    const { message } = input;
    const live = await loadLiveTriggers(db, input.accountId, channel);
    const instagram = channel === "instagram";
    let entry = pickEntry(live, (trigger) =>
      triggerRank(trigger, message, input.isFirstInboundMessage, instagram),
    );
    if (!entry && instagram && message.kind === "text" && !message.opened) {
      // Only when no rule matched: each check is paid by the company.
      const wanted = live.filter(({ trigger: { type, config } }) =>
        type === "keyword" && config.mode === "intent" && typeof config.intent === "string" && config.intent.trim());
      const index = await matchIntent(db, {
        accountId: input.accountId,
        conversationId: input.conversationId,
        text: message.text,
        intents: wanted.map(({ trigger }) => trigger.config.intent as string),
      });
      entry = wanted[index] ?? null;
    }
    if (!entry || !entry.flow.entry_node_id) {
      return { consumed: false, outcome: "no_match" };
    }
    const { flow, version, trigger } = entry;
    // A flow that is already waiting would start over with a repeated notice.
    if (await isDuplicateInbound(db, input.accountId, input.contactId, message.meta_message_id)) {
      return { consumed: true, outcome: "duplicate_inbound_ignored" };
    }
    const nodes = version
      ? nodeMap(version.nodes)
      : await loadAllNodes(db, flow.id);
    const result = await startNewRun(db, flow, version, input, nodes, undefined, trigger.id);
    if (trigger.type === "instagram_story_reply" && trigger.config.like && result.outcome !== "duplicate_inbound_ignored") {
      // Only a courtesy: it never stops the flow.
      await sendInstagramReaction(input.accountId, input.contactId, message.meta_message_id, "❤️").catch((err) => {
        console.warn("[flows] story answer not liked:", err instanceof Error ? err.message : err);
      });
    }
    return result;
  } catch (err) {
    console.error(
      "[flows] dispatchInboundToFlows threw:",
      err instanceof Error ? err.message : err,
    );
    return { consumed: false, outcome: "no_match" };
  }
}

/**
 * Someone commented on a post. The direct message goes first: the public
 * answer says it was sent, so it is only posted when that is true.
 */
export async function dispatchCommentToFlows(input: {
  accountId: string;
  userId: string;
  comment: CommentInput;
  /** Called only when a flow wants the comment. */
  openConversation: () => Promise<{ contactId: string; conversationId: string }>;
  /** Last step that may fail and be repeated. After it nothing is. */
  beforeSend: (conversationId: string) => Promise<void>;
}): Promise<void> {
  const db = supabaseAdmin();
  const { accountId, comment } = input;
  const entry = pickEntry(
    await loadLiveTriggers(db, accountId, "instagram"),
    ({ type, config }) => commentRank(comment, type, config),
  );
  if (!entry?.flow.entry_node_id) return;
  const { flow, version, trigger } = entry;
  const { contactId, conversationId } = await input.openConversation();
  const { data: conversation, error } = await db
    .from("conversations")
    .select("automation_held, automation_paused_until")
    .eq("id", conversationId)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Set aside by the team on purpose: only they give it back.
  const status = automationStatus(conversation);
  if (status === "held") return;
  const open = await loadActiveRunForContact(db, accountId, contactId);
  if (open) {
    // The person is in a flow of another conversation: it is not touched.
    if (open.conversation_id && open.conversation_id !== conversationId) return;
    const working = /^(sending|thinking):/.test(open.block_state ?? "");
    // Something is going out right now. The queue brings the comment back.
    if (working && Date.now() - new Date(open.last_advanced_at).getTime() <= SENDING_STALE_MS) {
      throw new Error("flow_busy");
    }
  }
  const nodes = version ? nodeMap(version.nodes) : await loadAllNodes(db, flow.id);
  if (status === "paused") {
    // The short pause after a manual answer does not count: the person asked for
    // this flow by commenting. It ends here so the buttons of the flow work too.
    const { error: resumeError } = await db
      .from("conversations")
      .update({ automation_paused_until: null })
      .eq("id", conversationId)
      .eq("account_id", accountId)
      .eq("automation_held", false);
    if (resumeError) throw new Error(resumeError.message);
  }
  // Left waiting for an answer: who comments again starts from the top.
  if (open) await endRun(db, open.id, "completed", "restarted");
  await input.beforeSend(conversationId);

  const toAnswer = { id: comment.id, answered: false };
  try {
    const { flow_run_id: runId } = await startNewRun(
      db,
      flow,
      version,
      {
        contactId,
        conversationId,
        message: { meta_message_id: `comment:${comment.id}` },
      },
      nodes,
      toAnswer,
      trigger.id,
    );
    const reply = pickPublicReply(flow.trigger_config as Partial<InstagramCommentTriggerConfig>);
    if (!toAnswer.answered || !runId || !reply) return;
    try {
      await sendInstagramPublicReply(accountId, comment.id, reply);
      await logEvent(db, runId, "message_sent", null, { node_type: "public_reply" });
    } catch (err) {
      await logEvent(db, runId, "error", null, {
        reason: "public_reply_failed",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  } catch (err) {
    console.error("[flows] dispatchCommentToFlows threw:", err instanceof Error ? err.message : err);
  }
}

/** After this the moment has passed. */
const EVENT_MAX_AGE_MS = 24 * 3_600_000;
/** Flows that change contacts can start each other in circles. */
const MAX_EVENT_STARTS_PER_DAY = 5;

/**
 * Something happened to a contact and a live flow was waiting for it.
 *
 * Throws only BEFORE the run exists, so the caller can safely retry. "busy":
 * the person is in another flow or with someone of the team.
 */
export async function startRunForContactEvent(
  db: AdminClient,
  event: ContactEvent,
): Promise<{ outcome: "started" | "skipped" | "busy"; reason?: string }> {
  const skip = (reason: string) => ({ outcome: "skipped" as const, reason });
  if (Date.now() - new Date(event.created_at).getTime() > EVENT_MAX_AGE_MS) return skip("too_late");

  const contact = await loadContactSnapshot(db, event.account_id, event.contact_id);
  if (!contact) return skip("contact_not_found");
  const entry = (await loadLiveTriggers(db, event.account_id, { flowId: event.flow_id })).find(({ trigger }) =>
    matchesEvent(trigger, event) && conditionsOf(trigger.config).every((condition) => meetsCondition(condition, contact)));
  if (!entry?.flow.entry_node_id) return skip("conditions_not_met");
  const { flow, version, trigger } = entry;

  const channel = flow.channel ?? "whatsapp";
  const { data: conversations, error } = await db
    .from("conversations")
    .select("id, automation_held, automation_paused_until")
    .eq("account_id", event.account_id)
    .eq("contact_id", event.contact_id)
    .eq("channel", channel)
    .order("last_message_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const conversation = conversations?.[0] as ({ id: string } & Parameters<typeof automationStatus>[0]) | undefined;
  // Someone of another channel. On WhatsApp a phone is enough to be a contact of it.
  if (!conversation && (channel === "instagram" || !contact.fields.phone)) return skip("other_channel");
  if (conversation && automationStatus(conversation) !== "active") return { outcome: "busy" };

  const { data: runs, error: runsError } = await db
    .from("flow_runs").select("id")
    .eq("account_id", event.account_id).eq("contact_id", event.contact_id).eq("status", "active").is("resume_at", null).limit(1);
  if (runsError) throw new Error(runsError.message);
  if (runs?.length) return { outcome: "busy" };

  const { data: recent, error: recentError } = await db
    .from("flow_contact_events").select("id")
    .eq("flow_id", event.flow_id).eq("contact_id", event.contact_id).eq("status", "done")
    .gt("finished_at", new Date(Date.now() - 24 * 3_600_000).toISOString())
    .limit(MAX_EVENT_STARTS_PER_DAY);
  if (recentError) throw new Error(recentError.message);
  if ((recent?.length ?? 0) >= MAX_EVENT_STARTS_PER_DAY) return skip("daily_limit");

  const lastInbound = await lastCustomerMessageAt(db, conversation?.id ?? null);
  const nodes = version ? nodeMap(version.nodes) : await loadAllNodes(db, flow.id);
  try {
    const result = await startNewRun(
      db, flow, version,
      { contactId: event.contact_id, conversationId: conversation?.id ?? null, message: { meta_message_id: `event:${event.id}` } },
      nodes, undefined, trigger.id,
      lastInbound !== null && Date.now() - lastInbound < REPLY_WINDOW_MS,
    );
    if (result.outcome === "duplicate_inbound_ignored") return { outcome: "busy" };
    return result.flow_run_id ? { outcome: "started" } : skip("not_started");
  } catch (err) {
    // The run exists and may have sent something: it is not repeated.
    console.error("[flows] contact event:", err instanceof Error ? err.message : err);
    return { outcome: "started", reason: "interrupted" };
  }
}

async function handleReplyForActiveRun(
  db: AdminClient,
  run: FlowRunRow,
  message: ParsedInbound,
  nodes: Map<string, FlowGraphNode>,
): Promise<DispatchInboundResult> {
  // Note: we intentionally do NOT persist the raw customer text. A
  // `collect_input` prompt that asks "what's your card number?" would
  // otherwise leave the PAN sitting in flow_run_events.payload forever,
  // visible to anyone with access to the runs viewer or the events
  // table. Length is enough for "did they actually reply?" debugging;
  // for the captured value itself, the `node_entered` event already
  // records `captured_key` + `captured_length` after the var is stored.
  await logEvent(db, run.id, "reply_received", run.current_node_key, {
    meta_message_id: message.meta_message_id,
    reply_kind: message.kind,
    reply_id: message.kind === "interactive_reply" ? message.reply_id : null,
    text_length: message.kind === "text" ? message.text.length : null,
  });

  if (!run.current_node_key) {
    // Defensive — a run with status='active' but no current node is
    // malformed. Fail the run rather than spin.
    await endRun(db, run.id, "failed", "active_run_missing_current_node");
    return {
      consumed: true,
      flow_run_id: run.id,
      outcome: "no_match",
    };
  }

  const currentNode = nodes.get(run.current_node_key) ?? null;
  if (!currentNode) {
    await endRun(db, run.id, "failed", "current_node_not_found");
    return { consumed: true, flow_run_id: run.id, outcome: "no_match" };
  }

  if (currentNode.node_type === "ai") {
    const answers = Number(run.block_state?.split(":")[1]) || 0;
    if (!(await moveBlock(db, run, currentNode.node_key, `thinking:${answers}`))) {
      return { consumed: true, flow_run_id: run.id, outcome: "duplicate_inbound_ignored" };
    }
    const { outcome } = await talkWithAi(db, run, currentNode, nodes, answers, (message.kind === "text" ? message.text : message.reply_title).trim());
    return { consumed: true, flow_run_id: run.id, outcome };
  }

  if (currentNode.node_type === "message") {
    const answered = await answerMessageStep(db, run, currentNode, message, nodes);
    if (answered) return answered;
  }

  // Two ways a reply can advance:
  //   1. Interactive button/list tap on a send_buttons/send_list node.
  //   2. Text reply on a collect_input node — capture into vars.
  //
  // Everything else falls through to the fallback policy below.
  let matched: string | null = null;
  if (
    message.kind === "interactive_reply" &&
    (currentNode.node_type === "send_buttons" ||
      currentNode.node_type === "send_list")
  ) {
    matched = matchReplyId(currentNode, message.reply_id);
  } else if (
    message.kind === "text" &&
    run.channel === "instagram" &&
    currentNode.node_type === "send_buttons"
  ) {
    matched = matchOptionTitle(currentNode, message.text);
  } else if (
    message.kind === "text" &&
    currentNode.node_type === "collect_input"
  ) {
    const cfg = currentNode.config as unknown as CollectInputNodeConfig;
    const captured = message.text.trim();
    if (captured.length > 0 && cfg.var_key) {
      // Persist captured value + reset reprompt count atomically.
      const newVars = { ...run.vars, [cfg.var_key]: captured };
      const { error: capErr } = await db
        .from("flow_runs")
        .update({
          vars: newVars,
          reprompt_count: 0,
        })
        .eq("id", run.id);
      if (!capErr) {
        // Mirror the UPDATE in-memory so downstream interpolation in
        // the advance loop sees the captured var without us having to
        // re-SELECT the whole row.
        run.vars = newVars;
        run.reprompt_count = 0;
        await logEvent(db, run.id, "node_entered", currentNode.node_key, {
          captured_key: cfg.var_key,
          captured_length: captured.length,
        });
        matched = cfg.next_node_key;
      }
    }
  }

  if (matched) {
    // Reset reprompt count on a successful match. Skip the write when
    // already 0 — the collect_input capture branch above already
    // zeroed it, and interactive-reply matches against a fresh run
    // (post-prior-reset) are also already 0. The previous re-read of
    // the whole row was needed only because we weren't mirroring the
    // capture UPDATE into the in-memory `run`; now that we do, the
    // local copy is the source of truth.
    if (run.reprompt_count !== 0) {
      const { error } = await db
        .from("flow_runs")
        .update({ reprompt_count: 0 })
        .eq("id", run.id);
      if (!error) run.reprompt_count = 0;
    }
    const outcome = await advanceFromNodeKey(db, run, matched, nodes);
    return {
      consumed: true,
      flow_run_id: run.id,
      outcome: outcome.outcome,
    };
  }

  // No match → fallback. Apply the policy.
  const policy = resolveFallbackPolicy(
    (await loadFlow(db, run.flow_id))?.fallback_policy,
  );
  const newReprompts = run.reprompt_count + 1;
  await db
    .from("flow_runs")
    .update({ reprompt_count: newReprompts })
    .eq("id", run.id);

  const action = decideFallback({ policy, reprompt_count: newReprompts });
  await logEvent(db, run.id, "fallback_fired", run.current_node_key, {
    action: action.type,
    reprompt_count: newReprompts,
  });
  if (action.type === "ignore") {
    // Don't consume — let automations have a shot at it.
    return { consumed: false, flow_run_id: run.id, outcome: "no_match" };
  }
  if (action.type === "reprompt") {
    // Re-send the same prompt. Same node, no current_node_key change.
    if (currentNode.node_type === "send_buttons") {
      await sendButtonsAndSuspend(db, run, currentNode);
    } else if (currentNode.node_type === "send_list") {
      await sendListAndSuspend(db, run, currentNode);
    } else if (currentNode.node_type === "message") {
      await repeatChoices(db, run, currentNode);
    } else if (currentNode.node_type === "collect_input") {
      // Customer typed something we couldn't accept (empty after trim,
      // or var_key missing — rare). Re-send the prompt so they try again.
      const cfg = currentNode.config as unknown as CollectInputNodeConfig;
      try {
        await sendText(run, interpolateVars(cfg.prompt_text, run.vars));
      } catch (err) {
        await logEvent(db, run.id, "error", currentNode.node_key, {
          reason: "reprompt_send_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { consumed: true, flow_run_id: run.id, outcome: "fallback_fired" };
  }
  if (action.type === "handoff") {
    await handToTeam(db, run, run.current_node_key, "fallback_exhausted");
    return { consumed: true, flow_run_id: run.id, outcome: "handed_off" };
  }
  // action.type === 'end'
  await endRun(db, run.id, "completed", "fallback_exhausted_end");
  return { consumed: true, flow_run_id: run.id, outcome: "completed" };
}

async function startNewRun(
  db: AdminClient,
  flow: FlowRow,
  version: FlowVersionRow | null,
  input: { contactId: string; conversationId: string | null; message: { meta_message_id: string } },
  nodes: Map<string, FlowGraphNode>,
  comment?: CommentToAnswer,
  triggerId?: string,
  windowOpen = true,
  /** What it takes from the flow that started it. */
  from?: Pick<FlowRunRow, "vars" | "hops" | "spent">,
): Promise<DispatchInboundResult> {
  // INSERT — partial unique index `idx_one_active_run_per_contact`
  // catches concurrent inserts with 23505. We catch and return as
  // consumed:true (the parallel webhook handles it).
  const { data: inserted, error: insErr } = await db
    .from("flow_runs")
    .insert({
      flow_id: flow.id,
      channel: flow.channel ?? "whatsapp",
      version_id: version?.id ?? null,
      // Tenancy: NOT NULL post-017. The partial unique index
      // `idx_one_active_run_per_contact` is over (account_id,
      // contact_id) WHERE status='active', so two accounts sharing
      // a contact phone number each run their own flows independently.
      account_id: flow.account_id,
      // Audit: preserves the flow's author on the run row for log
      // attribution.
      user_id: flow.user_id,
      contact_id: input.contactId,
      conversation_id: input.conversationId,
      status: "active",
      current_node_key: flow.entry_node_id,
      ...(from ? { vars: from.vars, hops: from.hops } : {}),
    })
    .select("*")
    .maybeSingle();
  if (insErr) {
    // 23505 = unique_violation → another webhook is starting the run.
    const msg = insErr.message ?? "";
    if (msg.includes("23505") || msg.includes("duplicate key")) {
      return { consumed: true, outcome: "duplicate_inbound_ignored" };
    }
    console.error("[flows] startNewRun insert error:", insErr.message);
    return { consumed: false, outcome: "no_match" };
  }
  const run: FlowRunRow = { ...(inserted as FlowRunRow), comment, spent: from?.spent };
  // The same flow from the top: what was waiting in it does not go on in parallel.
  const { error: restartError } = await db.from("flow_runs")
    .update({ status: "completed", ended_at: new Date().toISOString(), end_reason: "restarted" })
    .eq("account_id", flow.account_id).eq("contact_id", input.contactId).eq("flow_id", flow.id)
    .eq("status", "active").not("resume_at", "is", null).neq("id", run.id);
  if (restartError) console.error("[flows] waiting run not ended:", restartError.message);
  if (input.message.meta_message_id.startsWith("event:")) run.spent = IN_BACKGROUND();
  await logEvent(db, run.id, "started", flow.entry_node_id, {
    flow_id: flow.id,
    trigger_type: flow.trigger_type,
    trigger_id: triggerId,
    meta_message_id: input.message.meta_message_id,
  });
  // Bump the flow's execution counter — used by the builder UI to
  // surface "X runs since activation" on the flow card.
  //
  // Atomic RPC (migration 012) rather than read-modify-write: two
  // concurrent webhooks starting runs for different contacts on the
  // same flow would otherwise both read N and both write N+1, losing
  // a count. Mirrors the automations engine's use of
  // `increment_automation_execution_count` (migration 007).
  const { error: incErr } = await db.rpc("increment_flow_execution_count", {
    p_flow_id: flow.id,
  });
  if (incErr) {
    // Non-fatal — the run itself succeeded; only the counter is off.
    console.error("[flows] execution_count rpc error:", incErr.message);
  }

  // Run the advance loop starting from the entry node.
  const outcome = await advanceFromNodeKey(db, run, flow.entry_node_id!, nodes, windowOpen);
  return {
    consumed: true,
    flow_run_id: run.id,
    outcome: outcome.outcome === "advanced" ? "started" : outcome.outcome,
  };
}

// ============================================================
// Timed waits — called by the job worker (./jobs.ts).
// ============================================================

/** WhatsApp and Instagram only accept free-form messages this long after the customer wrote. */
const REPLY_WINDOW_MS = 24 * 3_600_000;
/** A wait held back this long by a person would sound out of place. */
const MAX_LATE_MS = 24 * 3_600_000;

/** Another flow is talking to the person, or someone of the team is: try again later. */
export class RunBusyError extends Error {}

/**
 * Continues a run whose wait is over.
 *
 * Throws only BEFORE the run is claimed, so the caller can safely retry.
 * After the claim nothing is retried: a message may already have gone out,
 * and sending it twice is worse than stopping.
 */
export async function resumeWaitingRun(
  db: AdminClient,
  job: { flow_run_id: string; node_key: string; run_at: string },
  spent = IN_BACKGROUND(),
): Promise<"resumed" | "skipped"> {
  const { data, error } = await db
    .from("flow_runs")
    .select("*")
    .eq("id", job.flow_run_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const run = data as FlowRunRow | null;
  if (!run || run.status !== "active" || run.current_node_key !== job.node_key) {
    return "skipped";
  }
  if (!run.resume_at) {
    // An earlier worker claimed it and died on the way.
    await logEvent(db, run.id, "error", job.node_key, { reason: "interrupted" });
    await endRun(db, run.id, "failed", "interrupted");
    return "skipped";
  }
  const nodes = await loadRunNodes(db, run);
  const lastInbound = await lastCustomerMessageAt(db, run.conversation_id);
  const late = Date.now() - new Date(job.run_at).getTime() > MAX_LATE_MS;
  const busy = async () => {
    if (!late) throw new RunBusyError("contact_busy");
    await logEvent(db, run.id, "timeout", job.node_key, { reason: "resumed_too_late" });
    await endRun(db, run.id, "timed_out", "resumed_too_late");
    return "skipped" as const;
  };
  if (run.conversation_id) {
    const { data: conversation, error: conversationError } = await db.from("conversations")
      .select("automation_held, automation_paused_until").eq("id", run.conversation_id).maybeSingle();
    if (conversationError) throw new Error(conversationError.message);
    if (automationStatus(conversation) !== "active") return busy();
  }

  const { data: claimed, error: claimError } = await db
    .from("flow_runs")
    .update({ resume_at: null, last_advanced_at: new Date().toISOString() })
    .eq("id", run.id)
    .eq("status", "active")
    .eq("current_node_key", job.node_key)
    .not("resume_at", "is", null)
    .select("id");
  // Only one flow at a time talks to the person.
  if (claimError?.code === "23505") return busy();
  if (claimError) throw new Error(claimError.message);
  if (!claimed?.length) return "skipped";
  run.resume_at = null;
  run.spent = spent;

  try {
    const now = Date.now();
    if (late) {
      await logEvent(db, run.id, "timeout", job.node_key, { reason: "resumed_too_late" });
      await endRun(db, run.id, "timed_out", "resumed_too_late");
      return "skipped";
    }
    const next = (nodes.get(job.node_key)?.config as Partial<WaitNodeConfig> | undefined)
      ?.next_node_key;
    if (!run.contact_id || !run.conversation_id || !next) {
      await logEvent(db, run.id, "error", job.node_key, { reason: "missing_next_node" });
      await endRun(db, run.id, "failed", "missing_next_node");
      return "skipped";
    }
    await logEvent(db, run.id, "resumed", job.node_key);
    const windowOpen =
      lastInbound !== null && now - lastInbound < REPLY_WINDOW_MS;
    await advanceFromNodeKey(db, run, next, nodes, windowOpen);
  } catch (err) {
    await logEvent(db, run.id, "error", job.node_key, {
      reason: "resume_failed",
      detail: err instanceof Error ? err.message : String(err),
    });
    await endRun(db, run.id, "failed", "resume_failed");
  }
  return "resumed";
}

async function lastCustomerMessageAt(
  db: AdminClient,
  conversationId: string | null,
): Promise<number | null> {
  if (!conversationId) return null;
  const { data, error } = await db
    .from("messages")
    .select("created_at")
    .eq("conversation_id", conversationId)
    .eq("sender_type", "customer")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = (data as { created_at: string }[] | null)?.[0];
  return row ? new Date(row.created_at).getTime() : null;
}
