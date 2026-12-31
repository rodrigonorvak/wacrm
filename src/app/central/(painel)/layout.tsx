import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminAccessProvider } from "@/components/admin/admin-access";
import { AdminDenied } from "@/components/admin/admin-denied";
import { AdminShell } from "@/components/admin/admin-shell";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/account";
import { CENTRAL_LOGIN_COOKIE, canEnterCentral } from "@/lib/auth/central";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";

export const metadata: Metadata = {
  title: "Central Malybo",
  icons: { icon: "/central/icon-192.png", apple: "/central/apple-touch-icon.png" },
  robots: { index: false, follow: false },
};

async function loadAccess() {
  try {
    const admin = await requirePlatformAdmin();
    // The Central has its own login: a CRM session alone does not open it.
    const cookieStore = await cookies();
    if (cookieStore.get(CENTRAL_LOGIN_COOKIE)?.value !== admin.userId) return "signed-out";
    // Only the master admin and collaborators; areas limit what each one sees.
    if (!canEnterCentral({ role: admin.role, active: true })) return "denied";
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

export default async function CentralLayout({ children }: { children: React.ReactNode }) {
  const access = await loadAccess();
  if (access === "signed-out") redirect("/central/login");
  if (access === "denied") return <AdminDenied />;
  return (
    <AdminAccessProvider value={access}>
      <AdminShell>{children}</AdminShell>
    </AdminAccessProvider>
  );
}
