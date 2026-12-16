import type { SupabaseClient } from "@supabase/supabase-js";
import { runAutomationsForTrigger } from "@/lib/automations/engine";
import { sendMetaEventForStage } from "@/lib/integrations/meta-events";
import { skipQualifiedLead } from "@/lib/integrations/qualified-lead";

/** A form lead waits this long at the entry stage before moving on. */
export const FORM_STAGE_MOVE_DELAY_MS = 5 * 60 * 1000;

type MoveRow = {
  id: string;
  account_id: string;
  deal_id: string;
  contact_id: string | null;
  pipeline_id: string;
  from_stage_id: string;
  to_stage_id: string;
  send_meta: boolean;
};

/**
 * Moves form leads whose wait is over to the stage their ending chose,
 * then runs that stage's automations and Meta event. A lead someone
 * already moved by hand stays where it is.
 */
export async function runDueFormStageMoves(db: SupabaseClient, limit = 50): Promise<{ moved: number; skipped: number }> {
  const { data: due, error } = await db
    .from("form_stage_moves")
    .select("id, account_id, deal_id, contact_id, pipeline_id, from_stage_id, to_stage_id, send_meta")
    .eq("status", "pending")
    .lte("run_at", new Date().toISOString())
    .order("run_at")
    .limit(limit);
  if (error) throw new Error(error.message);

  let moved = 0;
  let skipped = 0;
  for (const row of (due ?? []) as MoveRow[]) {
    const { data: claim } = await db
      .from("form_stage_moves")
      .update({ status: "running" })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (!claim) continue;

    const finish = (status: "done" | "skipped" | "failed", note?: string) =>
      db.from("form_stage_moves").update({ status, note: note ?? null, processed_at: new Date().toISOString() }).eq("id", row.id);

    try {
      const { data: updated, error: moveError } = await db
        .from("deals")
        .update({ stage_id: row.to_stage_id })
        .eq("id", row.deal_id)
        .eq("account_id", row.account_id)
        .eq("stage_id", row.from_stage_id)
        .select("id")
        .maybeSingle();
      if (moveError) throw new Error(moveError.message);
      if (!updated) {
        skipped++;
        await finish("skipped", "lead já não estava na etapa de entrada");
        continue;
      }
      if (!row.send_meta) await skipQualifiedLead(db, row.deal_id);
      await runAutomationsForTrigger({
        accountId: row.account_id,
        triggerType: "deal_stage_entered",
        contactId: row.contact_id,
        context: { deal_id: row.deal_id, pipeline_id: row.pipeline_id, stage_id: row.to_stage_id },
      }).catch((err) => console.error("[forms] automations after move failed:", err));
      if (row.send_meta && row.contact_id) {
        await sendMetaEventForStage({
          accountId: row.account_id,
          pipelineId: row.pipeline_id,
          dealId: row.deal_id,
          contactId: row.contact_id,
          stageId: row.to_stage_id,
          value: 0,
          currency: "BRL",
        }).catch((err) => console.error("[forms] Meta event after move failed:", err));
      }
      moved++;
      await finish("done");
    } catch (err) {
      await finish("failed", err instanceof Error ? err.message.slice(0, 300) : "erro");
    }
  }
  return { moved, skipped };
}
