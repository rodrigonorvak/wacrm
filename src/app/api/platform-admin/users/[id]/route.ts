import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { emailPhotoUrl } from "@/lib/admin/email-photo";
import { canUseArea } from "@/lib/platform-areas";

type RouteContext = { params: Promise<{ id: string }> };

/** Why this person cannot be suspended or deleted here, if so. */
async function protectedReason(targetId: string, byOwner: boolean): Promise<string | null> {
  const { data, error } = await supabaseAdmin()
    .from("platform_admins")
    .select("role, active")
    .eq("user_id", targetId)
    .maybeSingle();
  if (error) throw error;
  if (data?.role === "super_admin" && data.active === true) return "O dono da plataforma não pode ser removido nem suspenso.";
  if (data && !byOwner) return "Só o dono mexe em quem trabalha no painel.";
  return null;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const platformAdmin = await requirePlatformAdmin();
    if (!canUseArea(platformAdmin, "users")) {
      return NextResponse.json({ error: "Acesso restrito ao administrador mestre" }, { status: 403 });
    }
    const { id } = await context.params;
    const admin = supabaseAdmin();
    const { data, error } = await admin.auth.admin.getUserById(id);
    if (error || !data.user) {
      return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
    }
    const { data: profile } = await admin
      .from("profiles")
      .select("full_name, avatar_url, account_id, account_role, access_status")
      .eq("user_id", id)
      .maybeSingle();
    let accountName: string | null = null;
    if (profile?.account_id) {
      const { data: account } = await admin.from("accounts").select("name").eq("id", profile.account_id).maybeSingle();
      accountName = account?.name ?? null;
    }
    const bannedUntil = data.user.banned_until;
    const suspended = Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now());
    return NextResponse.json({
      user: {
        id: data.user.id,
        email: data.user.email ?? null,
        full_name: profile?.full_name ?? null,
        photo_url: emailPhotoUrl(data.user.email, profile?.avatar_url),
        account_id: profile?.account_id ?? null,
        account_name: accountName,
        account_role: profile?.account_role ?? null,
        access_status: suspended ? "suspended" : "enabled",
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const platformAdmin = await requirePlatformAdmin();
    if (!canUseArea(platformAdmin, "users")) {
      return NextResponse.json({ error: "Acesso restrito ao administrador mestre" }, { status: 403 });
    }
    const { id } = await context.params;
    const body = (await request.json()) as { action?: unknown };
    if (body.action !== "suspend" && body.action !== "reactivate") {
      return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
    }

    const reason = await protectedReason(id, platformAdmin.role === "super_admin");
    if (reason) return NextResponse.json({ error: reason }, { status: 403 });

    const admin = supabaseAdmin();
    const banned = body.action === "suspend";
    const { error: authError } = await admin.auth.admin.updateUserById(id, {
      ban_duration: banned ? "876000h" : "none",
    });
    if (authError) {
      console.error("[platform-admin/users] access update failed:", authError.message);
      return NextResponse.json({ error: "Não foi possível atualizar o acesso do usuário" }, { status: 500 });
    }
    const { error: profileError } = await admin
      .from("profiles")
      .update({ access_status: banned ? "suspended" : "approved" })
      .eq("user_id", id);
    if (profileError) {
      console.error("[platform-admin/users] profile access update failed:", profileError.message);
      return NextResponse.json({ error: "Não foi possível atualizar o acesso do perfil" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const platformAdmin = await requirePlatformAdmin();
    if (platformAdmin.role !== "super_admin") {
      return NextResponse.json({ error: "Acesso restrito ao administrador mestre" }, { status: 403 });
    }
    const { id } = await context.params;
    if (id === platformAdmin.userId) {
      return NextResponse.json({ error: "Você não pode excluir sua própria conta de administrador" }, { status: 400 });
    }
    const reason = await protectedReason(id, true);
    if (reason) return NextResponse.json({ error: reason }, { status: 403 });
    const admin = supabaseAdmin();
    const { error: accountError } = await admin
      .from("accounts")
      .delete()
      .eq("owner_user_id", id);
    if (accountError) {
      console.error("[platform-admin/users] owned account deletion failed:", accountError.message);
      return NextResponse.json({ error: "Não foi possível excluir os dados da conta do usuário" }, { status: 500 });
    }
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) {
      console.error("[platform-admin/users] deletion failed:", error.message);
      return NextResponse.json({ error: "Não foi possível excluir o usuário" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
