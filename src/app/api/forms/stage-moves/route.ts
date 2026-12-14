import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { runDueFormStageMoves } from "@/lib/forms/stage-moves";

export const dynamic = "force-dynamic";

/**
 * Called every minute by the database scheduler (pg_cron). It only carries
 * out moves whose time has come, so an extra call changes nothing.
 */
export async function GET() {
  try {
    const result = await runDueFormStageMoves(supabaseAdmin());
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[forms/stage-moves]", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
