'use client';

import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { useAuth } from '@/hooks/use-auth';
import { AgentsPanel } from '@/components/agents/agents-panel';
import { useGlassTheme } from '@/hooks/use-glass-theme';
import { useIsPhone } from '@/hooks/use-is-phone';
import { SettingsRail } from '@/components/settings/settings-rail';
import { SettingsOverview } from '@/components/settings/settings-overview';
import { ProfileForm } from '@/components/settings/profile-form';
import { SecurityPanel } from '@/components/settings/security-panel';
import { AppearancePanel } from '@/components/settings/appearance-panel';
import { MobilePanel } from '@/components/settings/mobile-panel';
import { WhatsAppConfig } from '@/components/settings/whatsapp-config';
import { MetaIntegrations } from '@/components/settings/meta-integrations';
import { IntegrationsOverview } from '@/components/settings/integrations-overview';
import { TemplateManager } from '@/components/settings/template-manager';
import { QuickRepliesManager } from '@/components/settings/quick-replies-manager';
import { FieldsAndTagsPanel } from '@/components/settings/fields-and-tags-panel';
import { DealsSettings } from '@/components/settings/deals-settings';
import { MembersTab } from '@/components/settings/members-tab';
import { ApiKeysSettings } from '@/components/settings/api-keys-settings';
import { PlatformAppsSettings } from '@/components/settings/platform-apps-settings';
import { PluginsPanel } from '@/components/settings/plugins-panel';
import {
  PLATFORM_ADMIN_SECTIONS,
  resolveSection,
  type SettingsSection,
} from '@/components/settings/settings-sections';

// `useSearchParams` opts this page out of static prerendering unless it
// sits under a Suspense boundary. Without one, the production build hits
// the "missing Suspense with CSR bailout" error and the whole page bails
// to client-side rendering — shipping a settings screen whose rail never
// wires up its click handlers. You land on the section the URL carried
// (the account-menu Settings link points at `?tab=whatsapp`) and can't
// navigate away. Mirror the login/signup split: a thin wrapper supplies
// the boundary; the inner component reads the query string.
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { accountId, defaultCurrency } = useAuth();
  const { state: glass } = useGlassTheme(accountId);
  const t = useTranslations('Settings');
  const isPhone = useIsPhone();
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/platform-admin/me', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled) setIsSuperAdmin(json?.isSuperAdmin === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  // The URL (`?tab=`) is the single source of truth for the active
  // section — deep-linkable, and it keeps the existing links in the
  // app sidebar/header working. Legacy tab values (tags, custom-fields)
  // resolve onto their new home; unknown/empty → the Overview landing.
  const section = ((): SettingsSection => {
    const resolved = resolveSection(searchParams.get('tab'));
    if (resolved === 'mobile' && !isPhone) return 'overview';
    return PLATFORM_ADMIN_SECTIONS.includes(resolved) && !isSuperAdmin
      ? 'overview'
      : resolved;
  })();
  const integration = searchParams.get('integration');

  const go = (next: SettingsSection) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    params.delete('integration');
    const url = `/settings?${params.toString()}`;
    // Phone: each section is a screen of its own, so "back" returns to the list.
    if (section === 'overview' && window.matchMedia('(max-width: 1023px)').matches) router.push(url);
    else router.replace(url, { scroll: false });
  };

  const openMetaIntegration = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', 'integrations');
    params.set('integration', 'meta');
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  };

  // Cheap, fetch-free rail hints. The Overview landing carries the
  // full live status/counts; the rail just surfaces the two that are
  // already in context.
  const hints: Partial<Record<SettingsSection, ReactNode>> = useMemo(
    () => ({
      appearance: glass.active ? 'Vidro Fosco' : 'Padrão',
      deals: defaultCurrency,
    }),
    [glass.active, defaultCurrency],
  );

  const panel: Record<SettingsSection, ReactNode> = {
    overview: <SettingsOverview onSelect={go} isSuperAdmin={isSuperAdmin} />,
    profile: <ProfileForm />,
    security: <SecurityPanel />,
    appearance: <AppearancePanel />,
    mobile: <MobilePanel />,
    whatsapp: <WhatsAppConfig />,
    integrations: integration === 'meta' ? (
      <MetaIntegrations onBack={() => go('integrations')} />
    ) : (
      <IntegrationsOverview onOpenMeta={openMetaIntegration} />
    ),
    agents: <AgentsPanel />,
    templates: <TemplateManager />,
    'quick-replies': <QuickRepliesManager />,
    fields: <FieldsAndTagsPanel />,
    deals: <DealsSettings />,
    members: <MembersTab />,
    api: <ApiKeysSettings />,
    apps: <PlatformAppsSettings />,
    plugins: <PluginsPanel />,
  };

  return (
    <div className="settings-workspace grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="min-w-0 rounded-2xl bg-white p-3 max-lg:hidden shadow-[0_8px_24px_rgb(15_23_42_/_4%)]">
          <div className="lg:sticky lg:top-0">
            <SettingsRail active={section} onSelect={go} hints={hints} isSuperAdmin={isSuperAdmin} />
          </div>
        </aside>

        <div className={`min-h-[420px] min-w-0 rounded-2xl bg-white px-4 py-5 shadow-[0_8px_24px_rgb(15_23_42_/_4%)] sm:px-6 sm:py-6 ${section === 'overview' ? 'settings-home' : 'settings-panel'}`}>
          {section === 'overview' && (
            <div className="mb-6 border-b border-border pb-4 max-lg:hidden">
              <h1 className="text-lg font-semibold text-foreground">
                {t('pageTitle')}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{t('pageDesc')}</p>
            </div>
          )}
          <div key={section} className="crm-page-enter">{panel[section]}</div>
        </div>
    </div>
  );
}
