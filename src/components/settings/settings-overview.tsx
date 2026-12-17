'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useGlassTheme } from '@/hooks/use-glass-theme';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

import { PLATFORM_ADMIN_SECTIONS, SECTION_META, type SettingsSection } from './settings-sections';
import { SettingsChip, StatusDot } from './settings-chip';
import { ROLE_META } from './role-meta';

interface OverviewCounts {
  members: number | null;
  pendingInvites: number | null;
  templates: number | null;
  templatesPending: number | null;
  tags: number | null;
  customFields: number | null;
}

interface WhatsAppStatus {
  configured: boolean;
  connected: boolean;
}

interface MetaStatus {
  configured: boolean;
  connected: boolean;
}

/** Sections without live status; only the phone lists them here (no side rail). */
const PHONE_SECTIONS: { section: SettingsSection; subtitle: string; first?: boolean }[] = [
  { section: 'profile', subtitle: 'Nome, foto e e-mail', first: true },
  { section: 'security', subtitle: 'Senha e aparelhos conectados', first: true },
  { section: 'mobile', subtitle: 'Avisos e som de lead novo', first: true },
  { section: 'quick-replies', subtitle: 'Textos prontos para as conversas' },
  { section: 'plugins', subtitle: 'Contratos e outros extras' },
  { section: 'api', subtitle: 'Chaves para integrações' },
  { section: 'apps', subtitle: 'Apps da plataforma' },
];

export function SettingsOverview({
  onSelect,
  isSuperAdmin = false,
}: {
  isSuperAdmin?: boolean;
  onSelect: (section: SettingsSection) => void;
}) {
  const { user, profile, accountId, accountRole, defaultCurrency, canManageMembers } =
    useAuth();
  const t = useTranslations('Settings.overview');
  const tRoles = useTranslations('Settings.roles');
  const tSections = useTranslations('Settings.sections');

  const [counts, setCounts] = useState<OverviewCounts | null>(null);
  const [countsLoading, setCountsLoading] = useState(true);
  // WhatsApp status is tracked separately: its health check decrypts the
  // token and pings Meta, which is far slower than the cheap count
  // queries. Gating it independently keeps a slow/flaky Meta round-trip
  // from blanking the rest of the landing.
  const [whatsapp, setWhatsapp] = useState<WhatsAppStatus | null>(null);
  const [whatsappLoading, setWhatsappLoading] = useState(true);
  const [meta, setMeta] = useState<MetaStatus | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);

  useEffect(() => {
    if (!user?.id || !accountId) return;
    let cancelled = false;
    const supabase = createClient();
    const userId = user.id;
    const acctId = accountId;

    // Cheap counts — resolve fast, render immediately.
    (async () => {
      setCountsLoading(true);
      const [membersRes, invitesRes, templatesTotal, templatesPending, tagsRes, fieldsRes] =
        await Promise.allSettled([
          fetch('/api/account/members', { cache: 'no-store' }).then((r) => r.json()),
          canManageMembers
            ? fetch('/api/account/invitations', { cache: 'no-store' }).then((r) =>
                r.json(),
              )
            : Promise.resolve(null),
          supabase
            .from('message_templates')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId),
          supabase
            .from('message_templates')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId)
            .eq('status', 'PENDING'),
          supabase
            .from('tags')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId),
          supabase.from('custom_fields').select('id', { count: 'exact', head: true }),
        ]);

      if (cancelled) return;

      const members =
        membersRes.status === 'fulfilled' && Array.isArray(membersRes.value?.members)
          ? membersRes.value.members.length
          : null;
      const pendingInvites =
        invitesRes.status === 'fulfilled' &&
        invitesRes.value &&
        Array.isArray(invitesRes.value.invitations)
          ? invitesRes.value.invitations.length
          : null;

      setCounts({
        members,
        pendingInvites,
        templates:
          templatesTotal.status === 'fulfilled'
            ? templatesTotal.value.count ?? null
            : null,
        templatesPending:
          templatesPending.status === 'fulfilled'
            ? templatesPending.value.count ?? null
            : null,
        tags: tagsRes.status === 'fulfilled' ? tagsRes.value.count ?? null : null,
        customFields:
          fieldsRes.status === 'fulfilled' ? fieldsRes.value.count ?? null : null,
      });
      setCountsLoading(false);
    })();

    // WhatsApp connection status — slower, independent.
    (async () => {
      setWhatsappLoading(true);
      const [row, health] = await Promise.allSettled([
        supabase
          .from('whatsapp_config')
          .select('phone_number_id')
          .eq('account_id', acctId)
          .maybeSingle(),
        fetch('/api/whatsapp/config', { cache: 'no-store' }).then((r) => r.json()),
      ]);
      if (cancelled) return;
      setWhatsapp({
        configured: row.status === 'fulfilled' && !!row.value.data?.phone_number_id,
        connected: health.status === 'fulfilled' && !!health.value?.connected,
      });
      setWhatsappLoading(false);
    })();

    // Meta configuration status — account-scoped and read through the
    // same member-visible Supabase policy as the other settings tiles.
    (async () => {
      setMetaLoading(true);
      const result = await supabase
        .from('meta_integrations')
        .select('is_active')
        .eq('account_id', acctId)
        .limit(10);
      if (cancelled) return;
      const rows = result.data ?? [];
      const configured = rows.length > 0;
      setMeta({
        configured,
        connected: rows.some((row) => row.is_active === true),
      });
      setMetaLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, accountId, canManageMembers]);

  const displayName = profile?.full_name || profile?.email || t('yourAccount');
  const initial = (profile?.full_name || profile?.email || 'U').charAt(0).toUpperCase();
  const roleMeta = accountRole ? ROLE_META[accountRole] : null;

  const currencyLabel = t('currencyBRL');
  const { state: glass } = useGlassTheme(accountId);
  const themeName = glass.active ? 'Vidro Fosco' : 'Padrão';

  // Per-tile loading + subtitle. `null` counts render as a graceful
  // fallback so a single failed query never blanks a tile.
  const tiles: {
    section: SettingsSection;
    loading: boolean;
    subtitle: ReactNode;
  }[] = [
    {
      section: 'whatsapp',
      loading: whatsappLoading,
      subtitle: !whatsapp?.configured ? (
        t('notSetup')
      ) : whatsapp.connected ? (
        <>
          <StatusDot tone="ok" /> {t('connected')}
        </>
      ) : (
        <>
          <StatusDot tone="muted" /> {t('needsReconnecting')}
        </>
      ),
    },
    {
      section: 'integrations',
      loading: metaLoading,
      subtitle: !meta?.configured ? (
        t('notSetup')
      ) : meta.connected ? (
        <>
          <StatusDot tone="ok" /> {t('connected')}
        </>
      ) : (
        <>
          <StatusDot tone="muted" /> {t('needsReconnecting')}
        </>
      ),
    },
    { section: 'agents', loading: false, subtitle: 'Configuração, testes e uso da IA' },
    {
      section: 'members',
      loading: countsLoading,
      subtitle:
        counts?.members == null
          ? t('viewTeamMembers')
          : `${t('membersCount', { count: counts.members })}${
              counts.pendingInvites
                ? ` · ${t('pendingInvites', { count: counts.pendingInvites })}`
                : ''
            }`,
    },
    {
      section: 'templates',
      loading: countsLoading,
      subtitle:
        counts?.templates == null
          ? t('manageTemplates')
          : `${t('templatesCount', { count: counts.templates })}${
              counts.templatesPending
                ? ` · ${t('pendingReview', { count: counts.templatesPending })}`
                : ''
            }`,
    },
    {
      section: 'deals',
      loading: false,
      subtitle: `${defaultCurrency} — ${currencyLabel}`,
    },
    {
      section: 'fields',
      loading: countsLoading,
      subtitle:
        counts?.tags == null && counts?.customFields == null
          ? t('tagsAndFields')
          : `${t('tagsCount', { count: counts?.tags ?? 0 })} · ${t('fieldsCount', {
              count: counts?.customFields ?? 0,
            })}`,
    },
    {
      section: 'appearance',
      loading: false,
      subtitle: t('appearance', { theme: themeName }),
    },
  ];

  const phoneRows = PHONE_SECTIONS.filter(
    ({ section }) => isSuperAdmin || !PLATFORM_ADMIN_SECTIONS.includes(section),
  ).map((row) => ({ ...row, loading: false, phoneOnly: true }));
  const rows = [
    ...phoneRows.filter((row) => row.first),
    ...tiles.map((tile) => ({ ...tile, phoneOnly: false })),
    ...phoneRows.filter((row) => !row.first),
  ];

  return (
    <section className="animate-in fade-in-50 space-y-7 duration-200 max-lg:space-y-2">
      {/* Identity */}
      <div className="flex flex-wrap items-center gap-4 border-b border-border pb-5">
        <Avatar size="lg" className="size-14">
          {profile?.avatar_url ? (
            <AvatarImage src={profile.avatar_url} alt={displayName} />
          ) : null}
          <AvatarFallback className="bg-primary/10 text-xl text-primary">
            {initial}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-semibold text-foreground">
            {displayName}
          </div>
          {profile?.email ? (
            <div className="truncate text-sm text-muted-foreground">
              {profile.email}
            </div>
          ) : null}
        </div>
        {roleMeta ? (
          <SettingsChip variant={roleMeta.variant}>
            {tRoles(accountRole!)}
          </SettingsChip>
        ) : null}
      </div>

      {/* Section navigation */}
      <div className="crm-stagger grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {rows.map(({ section, loading, subtitle, phoneOnly }) => {
          const meta = SECTION_META[section];
          const Icon = meta.icon;
          return (
            <button
              key={section}
              type="button"
              onClick={() => onSelect(section)}
              data-warm-href={`/settings?tab=${section}`}
              className={cn(
                'group flex min-h-20 items-start gap-3.5 border-b border-border py-4 text-left transition-colors',
                'hover:text-primary max-lg:min-h-[72px] max-lg:items-center max-lg:py-3 max-lg:last:border-0 max-lg:active:opacity-60',
                phoneOnly && 'lg:hidden',
              )}
            >
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-primary max-lg:mt-0 max-lg:size-11 max-lg:rounded-full max-lg:bg-muted max-lg:text-foreground">
                <Icon className="size-4 max-lg:size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm max-lg:text-[16px] font-semibold text-foreground">
                  {tSections(section)}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground max-lg:text-[13px]">
                  {loading ? (
                    <>
                      <Loader2 className="size-3 animate-spin" /> {t('loading')}
                    </>
                  ) : (
                    subtitle
                  )}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
