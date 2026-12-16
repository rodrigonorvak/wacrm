import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { sendPush } from "@/lib/push/send";

const MAX_AGE_MS = 15 * 60 * 1000;

function sameSecret(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Called by the database when a lead (deal) is created. Sends one push to
 * every device of the account, once per lead.
 */
export async function POST(request: Request) {
  const db = supabaseAdmin();
  const supplied = request.headers.get("x-push-secret") ?? "";
  const { data: secret } = await db.from("app_secrets").select("value").eq("key", "push_hook_secret").maybeSingle();
  if (!secret?.value || !supplied || !sameSecret(supplied, secret.value as string)) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { deal_id?: string };
  if (typeof body.deal_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.deal_id)) {
    return NextResponse.json({ error: "deal_id" }, { status: 400 });
  }

  const { data: deal } = await db
    .from("deals")
    .select("id, account_id, title, source, created_at, contact:contacts(name, phone), pipeline:pipelines(name), stage:pipeline_stages(name)")
    .eq("id", body.deal_id)
    .maybeSingle();
  if (!deal) return NextResponse.json({ skipped: "not found" });
  if (Date.now() - new Date(deal.created_at as string).getTime() > MAX_AGE_MS) {
    return NextResponse.json({ skipped: "old" });
  }

  // Once per lead, even if the hook fires twice.
  const { error: claimError } = await db.from("push_deal_notices").insert({ deal_id: deal.id });
  if (claimError) return NextResponse.json({ skipped: "already sent" });

  const one = <T,>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);
  const contact = one(deal.contact as unknown as { name: string | null; phone: string | null } | null);
  const pipeline = one(deal.pipeline as unknown as { name: string } | null);
  const stage = one(deal.stage as unknown as { name: string } | null);
  const who = contact?.name || (deal.title as string | null) || contact?.phone || "Novo lead";
  const where = [pipeline?.name, stage?.name].filter(Boolean).join(" · ");
  const source = (deal.source as string | null)?.trim();

  const result = await sendPush(
    db,
    { accountId: deal.account_id as string },
    {
      title: `Novo lead: ${who}`.slice(0, 120),
      body: [where, source].filter(Boolean).join(" — ").slice(0, 200) || "Toque para abrir no CRM",
      url: `/pipelines/${deal.id}`,
      tag: `deal-${deal.id}`,
    },
  );
  return NextResponse.json(result);
}
