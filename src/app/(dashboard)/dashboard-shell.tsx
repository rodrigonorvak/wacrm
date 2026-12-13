"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useGlassTheme } from "@/hooks/use-glass-theme";
import {
  applyGlassState,
  DEFAULT_GLASS_STATE,
} from "@/lib/glass-theme";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { NotificationRise } from "@/components/layout/notification-rise";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import {
  FeatureAccessProvider,
  PlatformFeatureRouteGuard,
} from "@/components/platform/feature-access-provider";
import { cn } from "@/lib/utils";
import { LockKeyhole } from "lucide-react";

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading, accountId, supportSession, supportSessionLoading } = useAuth();
  const { state: glassTheme } = useGlassTheme(accountId);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const mobileConversationOpen =
    pathname === "/inbox" && searchParams.has("c");
  const supportRouteAllowed = pathname === "/automations"
    || pathname === "/automations/new"
    || /^\/automations\/[^/]+\/edit$/.test(pathname);

  // Sidebar drawer state — only used on mobile. On lg+ the sidebar is
  // always visible and this stays at `false` (ignored by the component).
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  useEffect(() => {
    applyGlassState(accountId ? glassTheme : DEFAULT_GLASS_STATE);
  }, [accountId, glassTheme]);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  // When someone enters the CRM, raise today's Follow Up notices.
  useEffect(() => {
    if (!user || supportSession) return;
    void fetch("/api/automations/follow-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sweep: true }),
    }).catch(() => undefined);
  }, [user, supportSession]);

  if (loading || (user && supportSessionLoading)) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="crm-loader" aria-hidden="true" />
          <p className="animate-pulse text-sm text-muted-foreground">Carregando...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-background max-lg:h-dvh">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      {!supportSession && <PresenceHeartbeat />}
      <NotificationRise />
      <Sidebar
        open={sidebarOpen}
        onClose={closeSidebar}
        hideMobileNav={mobileConversationOpen}
      />
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className={mobileConversationOpen ? "max-lg:hidden" : undefined}>
          <Header onOpenSidebar={() => setSidebarOpen(true)} />
        </div>
        {/* Thinner horizontal padding on mobile so cards have room to breathe. */}
        <main
          className={cn(
            "app-canvas min-h-0 flex-1 overflow-y-auto p-4 pb-20 sm:p-6 sm:pb-24 lg:pb-6",
            mobileConversationOpen && "max-lg:!overflow-hidden max-lg:!p-0 max-lg:!pb-0",
          )}
        >
          {/* Above every page: writes are being rejected and here's why.
              Renders nothing unless the account/role failed to resolve. */}
          {supportSession && !supportRouteAllowed ? (
            <section className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
              <LockKeyhole className="size-9 text-amber-600" />
              <h2 className="text-lg font-semibold">Área bloqueada durante o acesso de suporte</h2>
              <p className="max-w-md text-sm text-muted-foreground">
                Caixa de entrada, contatos, funis, calendário e demais áreas ficam indisponíveis para proteger os dados do cliente.
              </p>
            </section>
          ) : (
            <>
              <AccountAccessAlert />
              {/* Keyed by route so every page change replays the entrance. */}
              <div
                key={pathname}
                className={cn("crm-page-enter", mobileConversationOpen ? "h-full" : "min-h-full")}
              >
                <PlatformFeatureRouteGuard>{children}</PlatformFeatureRouteGuard>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <FeatureAccessProvider>
        <Suspense
          fallback={
            <div className="flex h-screen items-center justify-center bg-background">
              <div className="crm-loader" aria-hidden="true" />
            </div>
          }
        >
          <DashboardShellInner>{children}</DashboardShellInner>
        </Suspense>
      </FeatureAccessProvider>
    </AuthProvider>
  );
}
