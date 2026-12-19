'use client';

import { Suspense, useEffect, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { useAuth } from '@/hooks/use-auth';
import { useIsMaster } from '@/hooks/use-is-master';
import { useIsPhone } from '@/hooks/use-is-phone';
import { AgentsPanel } from '@/components/agents/agents-panel';
import { ApiKeysSettings } from '@/components/settings/api-keys-settings';
import { AppearancePanel } from '@/components/settings/appearance-panel';
import { CompanyPanel } from '@/components/settings/company-panel';
import { MobilePanel } from '@/components/settings/mobile-panel';
import { PlatformAppsSettings } from '@/components/settings/platform-apps-settings';
import { PluginsPanel } from '@/components/settings/plugins-panel';
import { ProfileForm } from '@/components/settings/profile-form';
import { SettingsOverview } from '@/components/settings/settings-overview';
import { SettingsRail } from '@/components/settings/settings-rail';
import { TemplateManager } from '@/components/settings/template-manager';
import { cn } from '@/lib/utils';
import {
  PLATFORM_ADMIN_SECTIONS,
  movedSection,
  resolveSection,
  type SettingsSection,
} from '@/components/settings/settings-sections';

/** These need the whole width; the others read better in a narrow column. */
const WIDE: readonly SettingsSection[] = ['agents', 'templates', 'apps'];

// `useSearchParams` needs a Suspense boundary, or the production build gives up
// on rendering the page on the server.
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const router = useRouter();
  const isPhone = useIsPhone();
  const isMaster = useIsMaster();
  const { isSupportSession } = useAuth();
  const tab = useSearchParams().get('tab');
  const moved = movedSection(tab);

  useEffect(() => {
    if (moved) router.replace(moved);
  }, [moved, router]);

  // The address is the only source of truth for what is open.
  const section = ((): SettingsSection => {
    // Inside a company, the platform owner only connects integrations.
    if (isSupportSession) return 'plugins';
    const asked = resolveSection(tab);
    const allowed =
      asked !== 'overview' &&
      (isPhone || asked !== 'mobile') &&
      (isMaster || !PLATFORM_ADMIN_SECTIONS.includes(asked));
    if (allowed) return asked;
    return isPhone ? 'overview' : 'profile';
  })();

  const go = (next: SettingsSection) => {
    const url = `/settings?tab=${next}`;
    // Phone: each section is a screen of its own, so "back" returns to the list.
    if (isPhone) router.push(url);
    else router.replace(url, { scroll: false });
  };

  if (moved) return null;

  const panel: Record<SettingsSection, ReactNode> = {
    overview: <SettingsOverview onSelect={go} isMaster={isMaster} />,
    profile: <ProfileForm />,
    appearance: <AppearancePanel />,
    mobile: <MobilePanel />,
    company: <CompanyPanel />,
    agents: <AgentsPanel />,
    templates: <TemplateManager />,
    plugins: <PluginsPanel />,
    apps: <PlatformAppsSettings />,
    api: <ApiKeysSettings />,
  };

  return (
    <div
      className={cn(
        'settings-workspace grid items-start gap-4',
        !isSupportSession && 'lg:grid-cols-[232px_minmax(0,1fr)]',
      )}
    >
      {!isSupportSession && <aside className="rounded-3xl bg-card p-3 pt-4 max-lg:hidden lg:sticky lg:top-0">
        <SettingsRail active={section} onSelect={go} isMaster={isMaster} />
      </aside>}
      <div className="settings-panel min-h-[420px] min-w-0 rounded-3xl bg-card lg:p-8">
        <div key={section} className={`crm-page-enter ${WIDE.includes(section) ? '' : 'max-w-3xl'}`}>
          {panel[section]}
        </div>
      </div>
    </div>
  );
}
