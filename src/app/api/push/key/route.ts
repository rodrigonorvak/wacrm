import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { vapidKeys } from "@/lib/push/send";

/** Public half of the VAPID pair, for the browser to subscribe. */
export async function GET() {
  const keys = await vapidKeys(supabaseAdmin());
  if (!keys) return NextResponse.json({ error: "push not configured" }, { status: 503 });
  return NextResponse.json({ publicKey: keys.publicKey }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
