import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/flows/admin-client";
import type { FormAnswers } from "@/lib/forms/answers";
import { cleanTracking, submitFormResponse } from "@/lib/forms/submit";
import type { FormRow } from "@/lib/forms/types";
import { clientIp, limitPublicRequest } from "@/lib/shared-rate-limit";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 128 * 1024;

/** Public endpoint the form page posts to: saves the answers and creates the lead. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const limited = await limitPublicRequest(supabaseAdmin(), "form-submit", clientIp(request), 20);
  if (limited) return limited;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Resposta grande demais." }, { status: 413 });
  }
  let body: { answers?: unknown; tracking?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Envio inválido." }, { status: 400 });
  }
  if (!body.answers || typeof body.answers !== "object" || Array.isArray(body.answers)) {
    return NextResponse.json({ error: "Envio inválido." }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { data: form } = await db.from("forms").select("*").eq("slug", slug).maybeSingle();
  if (!form) return NextResponse.json({ error: "Formulário não encontrado." }, { status: 404 });

  const tracking = cleanTracking(body.tracking);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) tracking.ip = forwarded;
  const userAgent = request.headers.get("user-agent");
  if (userAgent) tracking.userAgent = userAgent.slice(0, 500);

  try {
    const result = await submitFormResponse(db, form as FormRow, body.answers as FormAnswers, tracking);
    if (!result.ok) {
      return NextResponse.json({ error: result.error, fieldId: result.fieldId }, { status: result.status });
    }
    return NextResponse.json({ ok: true, metaEventId: result.metaEventId });
  } catch (error) {
    console.error("[forms] submit failed:", error);
    return NextResponse.json({ error: "Não foi possível enviar agora. Tente de novo." }, { status: 500 });
  }
}
