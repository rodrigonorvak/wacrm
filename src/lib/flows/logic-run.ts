/** What the condition and wait steps need to read before ./logic.ts decides. */
import { instagramProfile } from "@/lib/instagram/send";
import type { supabaseAdmin } from "./admin-client";
import { loadContactSnapshot } from "./contact-trigger";
import { asksInstagram, meetsStepCondition, type ConditionFacts, type ConditionsConfig } from "./logic";
import type { FlowRunRow } from "./types";

type AdminClient = ReturnType<typeof supabaseAdmin>;

/** Instagram did not answer: guessing would let through, or block, the wrong person. */
export class ProfileUnknownError extends Error {}

export async function meetsConditions(
  db: AdminClient, run: FlowRunRow, { match, conditions }: ConditionsConfig, windowOpen: boolean, lastMessageAt: () => Promise<number | null>,
): Promise<boolean> {
  if (conditions.length === 0) throw new Error("no_conditions");
  const contact = await loadContactSnapshot(db, run.account_id, run.contact_id!);
  if (!contact) throw new Error("contact_not_found");
  const facts: ConditionFacts = { contact, vars: run.vars, stages: new Set(), lastMessageAt: null, windowOpen, now: Date.now() };
  if (conditions.some(({ subject }) => subject === "deal_stage")) {
    const { data, error } = await db.from("deals").select("stage_id")
      .eq("account_id", run.account_id).eq("contact_id", run.contact_id!).eq("status", "open");
    if (error) throw new Error(error.message);
    facts.stages = new Set(((data ?? []) as { stage_id: string }[]).map((row) => row.stage_id));
  }
  if (conditions.some(({ subject }) => subject === "last_message")) facts.lastMessageAt = await lastMessageAt();

  // One that already decides saves asking Instagram.
  const decides = match === "any";
  if (conditions.some((condition) => !asksInstagram(condition) && meetsStepCondition(condition, facts) === decides)) return decides;
  const online = conditions.filter(asksInstagram);
  if (online.length === 0) return !decides;
  if (run.channel !== "instagram") throw new Error("only on Instagram");
  let profile;
  try {
    profile = await instagramProfile(run.account_id, run.contact_id!, online.map(({ subject }) => subject));
  } catch (error) {
    throw new ProfileUnknownError(error instanceof Error ? error.message : String(error));
  }
  return online.some((condition) => meetsStepCondition(condition, facts, profile) === decides) ? decides : !decides;
}

/** The value of a custom field of the company, as written. */
export async function fieldValue(db: AdminClient, run: FlowRunRow, fieldId: string): Promise<string | undefined> {
  const { data, error } = await db.from("contact_custom_values").select("value, custom_fields!inner(account_id)")
    .eq("contact_id", run.contact_id!).eq("custom_field_id", fieldId).eq("custom_fields.account_id", run.account_id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { value: string | null } | null)?.value ?? undefined;
}
