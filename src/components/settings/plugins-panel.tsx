'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';

import { useAuth } from '@/hooks/use-auth';
import { useIsMaster } from '@/hooks/use-is-master';
import { MetaAdsConnection, metaAdsStatus, useMetaAds } from '@/components/ads/meta-ads-connection';
import { companyHeaders } from '@/lib/company-header';
import { cn } from '@/lib/utils';
import { AsaasLogo, AutentiqueLogo, InstagramLogo, MetaLogo, WhatsAppLogo } from './brand-logos';
import { AsaasPlugin, AutentiquePlugin } from './contract-plugins';
import { InstagramPlugin } from './instagram-plugin';
import { MetaIntegrations } from './meta-integrations';
import { PluginScreen } from './plugin-screen';
import { SettingsPanelHead } from './settings-panel-head';
import { SettingsBlock } from './settings-row';
import { WhatsAppPlugin } from './whatsapp-plugin';

type PluginId = 'whatsapp' | 'instagram' | 'meta-ads' | 'meta' | 'asaas' | 'autentique';
/** "new" = never connected. null = could not tell, so nothing is claimed. */
type PluginState = { kind: 'on' | 'attention' | 'new'; detail?: string } | null;

const PLUGINS: { id: PluginId; name: string; description: string; logo: (props: { className?: string }) => ReactNode }[] = [
  { id: 'whatsapp', name: 'WhatsApp', description: 'Receba e responda as conversas dentro do CRM.', logo: WhatsAppLogo },
  { id: 'instagram', name: 'Instagram', description: 'Responda as mensagens diretas do Instagram dentro do CRM.', logo: InstagramLogo },
  { id: 'meta-ads', name: 'Meta Ads', description: 'Veja investimento, leads e conversas das campanhas.', logo: MetaLogo },
  { id: 'meta', name: 'Meta: leads e conversões', description: 'Traga leads dos formulários e devolva as vendas para a Meta.', logo: MetaLogo },
];
const CONTRACT_PLUGINS: typeof PLUGINS = [
  { id: 'asaas', name: 'Asaas', description: 'Cria a mensalidade quando o contrato é assinado.', logo: AsaasLogo },
  { id: 'autentique', name: 'Autentique', description: 'Gera o contrato e coleta as assinaturas.', logo: AutentiqueLogo },
];

async function getJson(url: string, accountId: string | null = null) {
  const response = await fetch(url, { cache: 'no-store', headers: companyHeaders(accountId) }).catch(() => null);
  return response?.ok ? response.json().catch(() => null) : null;
}

async function whatsappState(accountId: string | null): Promise<PluginState> {
  const data = await getJson('/api/whatsapp/config', accountId);
  if (!data) return null;
  if (data.connected) return { kind: 'on', detail: data.phone_info?.display_phone_number };
  return { kind: data.reason === 'no_config' || data.reason === 'no_account' ? 'new' : 'attention' };
}

async function instagramState(accountId: string | null): Promise<PluginState> {
  const data = await getJson('/api/integrations/instagram', accountId);
  if (!data) return null;
  if (!data.connection) return { kind: 'new' };
  if (data.connection.status === 'connected') return { kind: 'on', detail: `@${data.connection.username}` };
  return { kind: 'attention', detail: data.connection.status === 'choosing' ? 'Escolha a conta' : undefined };
}

async function metaAdsState(accountId: string | null): Promise<PluginState> {
  const data = await getJson('/api/integrations/meta-ads', accountId);
  if (!data) return null;
  if (!data.connection) return { kind: 'new' };
  return data.connection.ad_account_id
    ? { kind: 'on', detail: data.connection.ad_account_name ?? undefined }
    : { kind: 'attention', detail: 'Escolha a conta de anúncios' };
}

async function metaState(): Promise<PluginState> {
  const data = await getJson('/api/integrations/meta/config');
  if (!Array.isArray(data?.integrations)) return null;
  if (data.integrations.length === 0) return { kind: 'new' };
  return { kind: data.integrations.some((item: { is_active?: boolean }) => item.is_active) ? 'on' : 'attention' };
}

export function PluginsPanel() {
  const router = useRouter();
  const open = useSearchParams().get('plugin');
  const { accountId, isSupportSession } = useAuth();
  // Malybo's own contracts and the leads of the forms are not part of a support access.
  const isMaster = useIsMaster() && !isSupportSession;
  const plugins = isSupportSession ? PLUGINS.filter(({ id }) => id !== 'meta') : PLUGINS;
  const [states, setStates] = useState<Partial<Record<PluginId, PluginState>>>({});

  const put = useCallback((id: PluginId, state: PluginState) => {
    setStates((current) => ({ ...current, [id]: state }));
  }, []);
  const loadWhatsApp = useCallback(() => void whatsappState(accountId).then((state) => put('whatsapp', state)), [accountId, put]);
  const loadMetaAds = useCallback(() => void metaAdsState(accountId).then((state) => put('meta-ads', state)), [accountId, put]);

  const listOpen = !open;
  useEffect(() => {
    if (!listOpen) return;
    loadWhatsApp();
    loadMetaAds();
    void instagramState(accountId).then((state) => put('instagram', state));
    if (isSupportSession) return;
    void metaState().then((state) => put('meta', state));
    if (!isMaster) return;
    void getJson('/api/contracts/plugin').then((data) => {
      const from = (saved: boolean, test: boolean): PluginState =>
        !data ? null : saved ? { kind: 'on', detail: test ? 'Modo teste' : undefined } : { kind: 'new' };
      put('asaas', from(!!data?.asaas_key_saved, data?.asaas_env !== 'production'));
      put('autentique', from(!!data?.autentique_key_saved, !!data?.autentique_sandbox));
    });
  }, [listOpen, isMaster, isSupportSession, accountId, loadWhatsApp, loadMetaAds, put]);

  const back = () => router.push('/settings?tab=plugins', { scroll: false });

  if (open === 'whatsapp') return <WhatsAppPlugin onBack={back} onChanged={loadWhatsApp} />;
  if (open === 'instagram') return <InstagramPlugin onBack={back} />;
  if (open === 'meta-ads') return <MetaAdsPlugin onBack={back} />;
  if (open === 'meta' && !isSupportSession) return <MetaIntegrations onBack={back} />;
  if (open === 'asaas' && isMaster) return <AsaasPlugin onBack={back} />;
  if (open === 'autentique' && isMaster) return <AutentiquePlugin onBack={back} />;

  const list = (plugins: typeof PLUGINS) => (
    <ul className="-mx-3 max-lg:mx-0 max-lg:rounded-[26px] max-lg:bg-card max-lg:p-2">
      {plugins.map(({ id, name, description, logo: Logo }) => (
        <li key={id}>
          <button
            type="button"
            onClick={() => router.push(`/settings?tab=plugins&plugin=${id}`, { scroll: false })}
            className="group flex w-full items-center gap-4 rounded-2xl px-3 py-4 text-left transition-colors outline-none hover:bg-field/60 focus-visible:ring-2 focus-visible:ring-ring/60 active:bg-field"
          >
            <Logo className="size-8 shrink-0" />
            <span className="min-w-0 flex-1 max-sm:pr-2">
              <span className="block text-[15px] font-medium text-foreground">{name}</span>
              <span className="block text-sm text-muted-foreground max-sm:hidden">{description}</span>
            </span>
            <PluginStatus state={states[id]} loading={!(id in states)} />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <SettingsPanelHead title="Plugins" />
      {list(plugins)}
      {isMaster && (
        <>
          <h3 className="mt-8 mb-2 text-base font-semibold text-foreground max-lg:mt-5 max-lg:px-4 max-lg:text-[13px] max-lg:font-normal max-lg:text-muted-foreground">
            Contratos e cobrança
          </h3>
          {list(CONTRACT_PLUGINS)}
        </>
      )}
    </div>
  );
}

function MetaAdsPlugin({ onBack }: { onBack: () => void }) {
  const { state, error, reload } = useMetaAds();
  const { isSupportSession } = useAuth();
  return (
    <PluginScreen
      onBack={onBack}
      logo={<MetaLogo className="size-9" />}
      title="Meta Ads"
      status={error ?? (state ? metaAdsStatus(state) : undefined)}
      action={
        state?.connection?.ad_account_id && !isSupportSession ? (
          <Link href="/broadcasts/ads" className={buttonVariants({ size: 'lg' })}>
            Ver campanhas
          </Link>
        ) : null
      }
    >
      {state ? (
        <SettingsBlock>
          <MetaAdsConnection plain state={state} onChanged={reload} />
        </SettingsBlock>
      ) : (
        !error && <div className="crm-skeleton h-24 rounded-2xl" aria-busy="true" />
      )}
    </PluginScreen>
  );
}

function PluginStatus({ state, loading }: { state: PluginState | undefined; loading: boolean }) {
  if (loading) return <span className="crm-skeleton h-4 w-20 rounded-full" aria-hidden="true" />;
  if (!state) return null;
  if (state.kind === 'new') {
    return <span className="shrink-0 text-sm font-medium text-primary">Conectar</span>;
  }
  const on = state.kind === 'on';
  return (
    <span className="max-w-[45%] shrink-0 max-sm:max-w-none text-right text-sm">
      <span className={cn('block', on ? 'text-foreground' : 'text-amber-600')}>
        {on ? 'Conectado' : 'Precisa de atenção'}
      </span>
      {state.detail && <span className="block truncate text-muted-foreground max-sm:hidden">{state.detail}</span>}
    </span>
  );
}
