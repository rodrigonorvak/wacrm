import { NextResponse } from "next/server";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { sendPush } from "@/lib/push/send";

/** "Enviar teste": a notification to the caller's own devices. */
export async function POST() {
  try {
    const ctx = await getCurrentAccount();
    const result = await sendPush(
      supabaseAdmin(),
      { accountId: ctx.accountId, userId: ctx.userId },
      { title: "Notificações ativadas", body: "É assim que você vai ver cada lead novo.", url: "/pipelines", tag: "push-test" },
    );
    return NextResponse.json(result);
  } catch (error) {
    return toErrorResponse(error);
  }
}
