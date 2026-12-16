import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { runDueFormStageMoves } from "@/lib/forms/stage-moves";
import { runPendingQualifiedLeads } from "@/lib/integrations/qualified-lead";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called every minute by the database scheduler (pg_cron). It only carries
 * out moves whose time has come, so an extra call changes nothing.
 */
export async function GET() {
  try {
    const db = supabaseAdmin();
    const result = await runDueFormStageMoves(db);
    const qualified = await runPendingQualifiedLeads(db).catch((error) => {
      console.error("[forms/stage-moves] QualifiedLead:", error);
      return { sent: 0 };
    });
    return NextResponse.json({ ...result, qualified: qualified.sent }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[forms/stage-moves]", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
