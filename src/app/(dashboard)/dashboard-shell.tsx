"use client";

import { PageBarProvider } from "@/components/layout/page-bar";
import { AppShellSkeleton } from "@/components/layout/app-shell-skeleton";
import { Suspense, useEffect } from "react";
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
import { AutoUpdate } from "@/components/layout/auto-update";
import { HoverWarm } from "@/components/layout/hover-warm";
import { PushSetup } from "@/components/layout/push-setup";
import "@/lib/warm-fetch";
import {
  FeatureAccessProvider,
  PlatformFeatureRouteGuard,
} from "@/components/platform/feature-access-provider";
import { SupportBar } from "@/components/layout/support-bar";
import { isSupportRoute } from "@/lib/support-access";
import { appLoginIs, isAppLaunch } from "@/lib/auth/app-login";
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
  // Full-screen inner screens on the phone: no tab bar.
  const mobileDetailScreen =
    mobileConversationOpen ||
    /^\/(pipelines|forms|flows|automations|broadcasts)\/[^/]+/.test(pathname);
  // Lists and the lead sit on a rounded sheet under the title.
  const mobileSheet =
    ["/pipelines", "/inbox", "/contacts", "/notifications"].includes(pathname) ||
    /^\/pipelines\/[^/]+/.test(pathname);
  const mobileInboxList = pathname === "/inbox" && !mobileConversationOpen;
  // Editors have a bar of their own and use the whole window.
  const editorScreen =
    /^\/(flows|forms)\/[^/]+$/.test(pathname) ||
    /^\/automations\/(new|[^/]+\/edit)$/.test(pathname) ||
    /^\/broadcasts\/email\/(?!(senders|templates)$)[^/]+$/.test(pathname);
  const supportRouteAllowed = isSupportRoute(pathname);

  useEffect(() => {
    // While the account is still loading, keep what the boot script painted.
    if (accountId) applyGlassState(glassTheme);
    else if (!loading && !user) applyGlassState(DEFAULT_GLASS_STATE);
  }, [accountId, glassTheme, loading, user]);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  // Opened from the app's icon without a login made in the app (the server
  // already handles it when the browser tells it where the visit came from).
  useEffect(() => {
    if (!user || !document.referrer.startsWith("android-app://")) return;
    if (!isAppLaunch(document.referrer, new URLSearchParams()) || appLoginIs(user.id)) return;
    window.location.replace("/login?app=1");
  }, [user]);

  // Apps installed before version 1.3 still launch on the funnel: the first
  // screen of the session goes to the home instead.
  useEffect(() => {
    const fromApp =
      document.referrer.startsWith("android-app://") ||
      window.matchMedia("(display-mode: standalone)").matches;
    if (!fromApp || sessionStorage.getItem("wacrm.opened")) return;
    sessionStorage.setItem("wacrm.opened", "1");
    if (window.location.pathname === "/pipelines" && !window.location.search) router.replace("/dashboard");
  }, [router]);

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
    return <AppShellSkeleton />;
  }

  if (!user) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-background max-lg:h-dvh">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      {!supportSession && <PresenceHeartbeat />}
      <HoverWarm />
      <AutoUpdate />
      {!supportSession && <PushSetup />}
      <NotificationRise />
      <Sidebar hideMobileNav={mobileDetailScreen} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className={mobileConversationOpen ? "max-lg:hidden" : editorScreen ? "lg:hidden" : undefined}>
          <Header />
        </div>
        {/* Thinner horizontal padding on mobile so cards have room to breathe. */}
        <main
          className={cn(
            "app-canvas min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-4 max-lg:pt-1 max-lg:pb-[calc(104px+env(safe-area-inset-bottom))] sm:p-6 lg:p-6",
            editorScreen && "lg:!p-0",
            mobileSheet && !mobileConversationOpen && "m-sheet max-lg:pt-4",
            mobileInboxList && "max-lg:!overflow-hidden max-lg:!p-0",
            mobileDetailScreen && !mobileConversationOpen && "max-lg:pb-[calc(24px+env(safe-area-inset-bottom))]",
            mobileConversationOpen && "max-lg:!overflow-hidden max-lg:!p-0 max-lg:!pb-0",
          )}
        >
          {/* Above every page: writes are being rejected and here's why.
              Renders nothing unless the account/role failed to resolve. */}
          {supportSession && (
            <SupportBar accountName={supportSession.accountName} expiresAt={supportSession.expiresAt} />
          )}
          {supportSession && !supportRouteAllowed ? (
            <section className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
              <LockKeyhole className="size-9 text-muted-foreground" />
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
                className={cn("crm-page-enter", mobileConversationOpen ? "h-full" : mobileInboxList ? "min-h-full max-lg:h-full" : editorScreen ? "min-h-full lg:h-full" : "min-h-full")}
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
          fallback={<AppShellSkeleton />}
        >
          <PageBarProvider>
            <DashboardShellInner>{children}</DashboardShellInner>
          </PageBarProvider>
        </Suspense>
      </FeatureAccessProvider>
    </AuthProvider>
  );
}
