/** Does the actions of ./actions.ts. Every id is checked against the company of the run. */
import { runAutomationsForTrigger } from "@/lib/automations/engine";
import { addContactTagAndDispatch } from "@/lib/contacts/tag-events";
import { removeContactTag } from "@/lib/contacts/tag-write";
import { sendMetaEvent, sendMetaEventForStage } from "@/lib/integrations/meta-events";
import { isDeliverableUrl } from "@/lib/webhooks/ssrf";
import type { supabaseAdmin } from "./admin-client";
import { needsPerson, NOTICE_MAX, type FlowAction } from "./actions";
import { fillText, usesPersonalData } from "./answers";
import { loadPersonalData, saveField } from "./message-run";
import type { FlowRunRow } from "./types";

type AdminClient = ReturnType<typeof supabaseAdmin>;

/** Seconds of pauses and of other systems in one answer, well inside the time of the server. */
export const MAX_PAUSE_PER_ANSWER = 20;
/** Of the whole answer of the other system. */
const MAX_ANSWER_BYTES = 100_000;
const MAX_SAVED = 2000;

const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

/** Throws when it could not be done; the caller records it and goes on. */
export async function runAction(db: AdminClient, run: FlowRunRow, action: FlowAction): Promise<void> {
  const accountId = run.account_id;
  const contactId = run.contact_id!;
  const fill = async (text: string) => fillText(text, run.vars, usesPersonalData(text) ? await loadPersonalData(db, run) : null).trim();
  const conversation = async (patch: Record<string, unknown>) => {
    if (!run.conversation_id) throw new Error("no_conversation");
    check((await db.from("conversations").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", run.conversation_id).eq("account_id", accountId)).error);
  };

  switch (action.kind) {
    case "add_tag":
      await addContactTagAndDispatch({
        db, accountId, contactId, tagId: action.tag_id,
        context: { conversation_id: run.conversation_id ?? undefined, vars: run.vars },
      });
      return;
    case "remove_tag":
      return removeContactTag(db, { accountId, contactId, tagId: action.tag_id });
    case "set_field": {
      const value = await fill(action.value);
      // An answer that is not there yet must not erase what the contact has.
      if (!value) throw new Error("empty_value");
      return saveField(db, run, action.field!, value.slice(0, MAX_SAVED));
    }
    case "clear_field": return saveField(db, run, action.field!, "");
    case "open_conversation": return conversation({ status: "open" });
    case "close_conversation": return conversation({ status: "closed" });
    case "assign_conversation":
      if ((await members(db, accountId, [action.user_id])).length === 0) throw new Error("member_not_found");
      return conversation({ assigned_agent_id: action.user_id });
    case "pause_bot":
      return conversation(action.minutes > 0
        ? { automation_paused_until: new Date(Date.now() + action.minutes * 60_000).toISOString() }
        : { automation_held: true });
    case "notify": {
      const people = await members(db, accountId, action.user_ids);
      if (people.length === 0) throw new Error("member_not_found");
      const text = (await fill(action.text)).slice(0, NOTICE_MAX);
      const { data: contact, error } = await db.from("contacts").select("name, phone").eq("id", contactId).eq("account_id", accountId).maybeSingle();
      check(error);
      const who = contact as { name: string | null; phone: string | null } | null;
      return check((await db.from("notifications").insert(people.map((user_id) => ({
        account_id: accountId, user_id, type: "flow_notice", contact_id: contactId, conversation_id: run.conversation_id,
        title: text || "Aviso do fluxo", body: who?.name || who?.phone || null,
      })))).error);
    }
    case "create_deal": case "move_deal": return placeDeal(db, run, action);
    case "assign_seller": {
      const { data: seller, error } = await db.from("profiles").select("id").eq("id", action.profile_id).eq("account_id", accountId).maybeSingle();
      check(error);
      if (!seller) throw new Error("member_not_found");
      const deal = await openDeal(db, run);
      if (!deal) throw new Error("no_open_deal");
      return check((await db.from("deals").update({ assigned_to: action.profile_id }).eq("id", deal.id).eq("account_id", accountId)).error);
    }
    case "meta_event": {
      const deal = await openDeal(db, run, action.pipeline_id);
      if (!deal) throw new Error("no_open_deal");
      const { data, error } = await db.from("meta_integrations").select("id")
        .eq("account_id", accountId).eq("pipeline_id", action.pipeline_id).eq("is_active", true).limit(1);
      check(error);
      if (!data?.length) throw new Error("meta_not_connected");
      return sendMetaEvent({ accountId, pipelineId: action.pipeline_id, dealId: deal.id, contactId, stageId: deal.stage_id, eventName: action.event });
    }
    case "webhook": {
      const spent = (run.spent ??= { messages: 0, seconds: 0 });
      const seconds = Math.min(10, MAX_PAUSE_PER_ANSWER - spent.seconds);
      if (seconds < 1) throw new Error("no_time_left");
      const started = Date.now();
      return askOutside(db, run, action, seconds).finally(() => {
        spent.seconds += (Date.now() - started) / 1000;
      });
    }
    default: throw new Error("unknown_action");
  }
}

async function members(db: AdminClient, accountId: string, ids: string[]): Promise<string[]> {
  const { data, error } = await db.from("profiles").select("user_id").eq("account_id", accountId).in("user_id", ids);
  check(error);
  return ((data ?? []) as { user_id: string }[]).map(({ user_id }) => user_id);
}

async function openDeal(db: AdminClient, run: FlowRunRow, pipelineId?: string) {
  let query = db.from("deals").select("id, stage_id").eq("account_id", run.account_id).eq("contact_id", run.contact_id!).eq("status", "open");
  if (pipelineId) query = query.eq("pipeline_id", pipelineId);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1);
  check(error);
  return (data as { id: string; stage_id: string }[] | null)?.[0] ?? null;
}

async function placeDeal(db: AdminClient, run: FlowRunRow, { kind, pipeline_id, stage_id }: Extract<FlowAction, { stage_id: string }>) {
  const { data: stage, error: stageError } = await db.from("pipeline_stages").select("name, stage_type")
    .eq("id", stage_id).eq("pipeline_id", pipeline_id).maybeSingle();
  check(stageError);
  if (!stage) throw new Error("stage_not_found");
  if (needsPerson(stage as { name: string; stage_type: string | null })) throw new Error("stage_needs_value_or_date");
  const { data, error } = await db.rpc("flow_place_deal", {
    p_account_id: run.account_id, p_user_id: run.user_id, p_contact_id: run.contact_id, p_conversation_id: run.conversation_id,
    p_pipeline_id: pipeline_id, p_stage_id: stage_id, p_mode: kind === "create_deal" ? "create" : "move",
  });
  check(error);
  const placed = (data as { deal_id: string; changed: boolean }[] | null)?.[0];
  if (!placed) throw new Error("no_open_deal");
  if (!placed.changed) return;
  // The same that happens when someone of the team moves the card.
  const later = await Promise.allSettled([
    runAutomationsForTrigger({
      accountId: run.account_id, triggerType: "deal_stage_entered", contactId: run.contact_id,
      context: { deal_id: placed.deal_id, pipeline_id, stage_id, conversation_id: run.conversation_id ?? undefined },
    }),
    sendMetaEventForStage({
      accountId: run.account_id, pipelineId: pipeline_id, dealId: placed.deal_id, contactId: run.contact_id!, stageId: stage_id, value: 0, currency: "BRL",
    }),
  ]);
  for (const result of later) if (result.status === "rejected") console.error("[flows] after moving the deal:", result.reason);
}

/** "pedido.itens.0.nome" inside the answer. */
export function readPath(answer: unknown, path: string): string | null {
  let value = answer;
  for (const key of path.trim().split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return null;
    value = (value as Record<string, unknown>)[key];
  }
  if (value === null || value === undefined) return null;
  return (typeof value === "object" ? JSON.stringify(value) : String(value)).slice(0, MAX_SAVED);
}

async function askOutside(db: AdminClient, run: FlowRunRow, { url, save }: Extract<FlowAction, { kind: "webhook" }>, seconds: number) {
  // The server makes the request, so it never goes to an internal address.
  if (!(await isDeliverableUrl(url.trim()))) throw new Error("address_not_allowed");
  const data = await loadPersonalData(db, run);
  if (!data) throw new Error("contact_not_found");
  const { fields, ...contact } = data;
  const response = await fetch(url.trim(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      flow_id: run.flow_id, channel: run.channel ?? "whatsapp",
      contact: { id: run.contact_id, ...contact, fields: Object.fromEntries(fields) }, answers: run.vars,
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(seconds * 1000),
  });
  if (!response.ok) throw new Error(`answered_${response.status}`);
  if (save.length === 0) return;
  const text = await readLimited(response);
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Error("answer_is_not_json");
  }
  const vars = { ...run.vars };
  for (const { path, var_key } of save) {
    const value = readPath(answer, path);
    if (value !== null) vars[var_key] = value;
  }
  check((await db.from("flow_runs").update({ vars }).eq("id", run.id).eq("status", "active")).error);
  run.vars = vars;
}

async function readLimited(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_ANSWER_BYTES) {
      await reader.cancel();
      throw new Error("answer_too_long");
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}
