import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  CENTRAL_APP_LOGIN_COOKIE,
  CENTRAL_DENIED_MESSAGE,
  CENTRAL_LOGIN_COOKIE,
  CENTRAL_LOGIN_MAX_AGE,
  canEnterCentral,
} from "@/lib/auth/central";

const cookieOptions = (maxAge: number) => ({
  path: "/",
  maxAge,
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
});

/** Called right after signing in on /central/login: opens the Central for the master admin only. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Entre com o seu e-mail e senha" }, { status: 401 });

  const { data: admin, error } = await supabase
    .from("platform_admins")
    .select("role, active")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    console.error("[central] access lookup failed:", error.message);
    return NextResponse.json({ error: "Não foi possível validar o acesso. Tente novamente." }, { status: 500 });
  }
  if (!canEnterCentral(admin)) return NextResponse.json({ error: CENTRAL_DENIED_MESSAGE }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { app?: unknown };
  const response = NextResponse.json({ ok: true });
  response.cookies.set(CENTRAL_LOGIN_COOKIE, user.id, cookieOptions(CENTRAL_LOGIN_MAX_AGE));
  if (body.app === true) response.cookies.set(CENTRAL_APP_LOGIN_COOKIE, user.id, cookieOptions(CENTRAL_LOGIN_MAX_AGE));
  return response;
}

/** Leaving the Central: closes it here without touching the CRM session. */
export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(CENTRAL_LOGIN_COOKIE, "", cookieOptions(0));
  response.cookies.set(CENTRAL_APP_LOGIN_COOKIE, "", cookieOptions(0));
  return response;
}
