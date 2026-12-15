import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";

type Body = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

function valid(body: Body): body is { endpoint: string; keys: { p256dh: string; auth: string } } {
  return (
    typeof body.endpoint === "string" &&
    body.endpoint.startsWith("https://") &&
    body.endpoint.length < 1000 &&
    typeof body.keys?.p256dh === "string" &&
    typeof body.keys?.auth === "string" &&
    body.keys.p256dh.length < 200 &&
    body.keys.auth.length < 100
  );
}

/** Saves this device for the signed-in user's account. */
export async function POST(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const body = (await request.json().catch(() => ({}))) as Body;
    if (!valid(body)) return NextResponse.json({ error: "Inscrição inválida." }, { status: 400 });
    const { error } = await supabaseAdmin()
      .from("push_subscriptions")
      .upsert(
        {
          user_id: ctx.userId,
          account_id: ctx.accountId,
          endpoint: body.endpoint,
          p256dh: body.keys.p256dh,
          auth: body.keys.auth,
          user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
        },
        { onConflict: "endpoint" },
      );
    if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** Removes this device (only if it belongs to the caller). */
export async function DELETE(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const body = (await request.json().catch(() => ({}))) as Body;
    if (typeof body.endpoint !== "string") return NextResponse.json({ error: "Inscrição inválida." }, { status: 400 });
    await supabaseAdmin().from("push_subscriptions").delete().eq("endpoint", body.endpoint).eq("user_id", ctx.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
