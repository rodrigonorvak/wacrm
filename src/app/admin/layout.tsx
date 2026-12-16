import { redirect } from "next/navigation";
import { AdminAccessProvider } from "@/components/admin/admin-access";
import { AdminDenied } from "@/components/admin/admin-denied";
import { AdminShell } from "@/components/admin/admin-shell";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/account";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";

async function loadAccess() {
  try {
    const admin = await requirePlatformAdmin();
    const { data } = await admin.supabase
      .from("profiles")
      .select("account_id")
      .eq("user_id", admin.userId)
      .maybeSingle();
    return {
      isOwner: admin.role === "super_admin",
      areas: admin.areas,
      hasAccount: !!data?.account_id,
      themeKey: (data?.account_id as string | null | undefined) ?? admin.userId,
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) return "signed-out";
    if (error instanceof ForbiddenError) return "denied";
    throw error;
  }
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await loadAccess();
  if (access === "signed-out") redirect("/login");
  if (access === "denied") return <AdminDenied />;
  return (
    <AdminAccessProvider value={access}>
      <AdminShell>{children}</AdminShell>
    </AdminAccessProvider>
  );
}
