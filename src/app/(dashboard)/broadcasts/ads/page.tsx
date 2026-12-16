'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Eye,
  Loader2,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  Settings2,
  ShoppingBag,
  UserPlus,
} from 'lucide-react';

import { MetaAdsConnection, useMetaAds } from '@/components/ads/meta-ads-connection';
import { SpendChart } from '@/components/ads/spend-chart';
import { MetricCard } from '@/components/dashboard/metric-card';
import { Skeleton } from '@/components/dashboard/skeleton';
import { Button } from '@/components/ui/button';
import { localDayKey } from '@/lib/dashboard/date-utils';
import type { AdCampaign, AdsReport } from '@/lib/meta-ads';
import { cn } from '@/lib/utils';

const PERIODS = [
  { key: 'today', label: 'Hoje' },
  { key: '7', label: '7 dias' },
  { key: '30', label: '30 dias' },
  { key: 'month', label: 'Este mês' },
  { key: '90', label: '90 dias' },
] as const;
type Period = (typeof PERIODS)[number]['key'];

function rangeOf(period: Period) {
  const now = new Date();
  const from = new Date(now);
  if (period === 'month') from.setDate(1);
  else if (period !== 'today') from.setDate(now.getDate() - Number(period) + 1);
  return { since: localDayKey(from), until: localDayKey(now) };
}

const STATUS: Record<string, string> = {
  ACTIVE: 'Ativa',
  PAUSED: 'Pausada',
  CAMPAIGN_PAUSED: 'Pausada',
  ARCHIVED: 'Arquivada',
  DELETED: 'Excluída',
  IN_PROCESS: 'Processando',
  WITH_ISSUES: 'Com problema',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-normal whitespace-nowrap text-muted-foreground">
      <span
        aria-hidden
        className={cn(
          'size-2 rounded-full',
          status === 'ACTIVE'
            ? 'bg-emerald-500'
            : status === 'WITH_ISSUES'
              ? 'bg-amber-500'
              : 'bg-muted-foreground/40',
        )}
      />
      {STATUS[status] ?? 'Sem status'}
    </span>
  );
}

const number = new Intl.NumberFormat('pt-BR');

export default function AdsPage() {
  const { state, error: stateError, reload } = useMetaAds();
  const [period, setPeriod] = useState<Period>('30');
  const [report, setReport] = useState<AdsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showConnection, setShowConnection] = useState(false);
  const request = useRef(0);
  const adAccountId = state?.connection?.ad_account_id ?? null;
  const currency = state?.connection?.currency ?? 'BRL';

  const money = useMemo(() => {
    const exact = new Intl.NumberFormat('pt-BR', { style: 'currency', currency });
    const whole = new Intl.NumberFormat('pt-BR', { style: 'currency', currency, maximumFractionDigits: 0 });
    return (value: number, rounded = false) => (rounded && value >= 10 ? whole : exact).format(value);
  }, [currency]);

  const load = useCallback(async () => {
    if (!adAccountId) return;
    const id = ++request.current;
    setLoading(true);
    setError(null);
    const response = await fetch(
      `/api/integrations/meta-ads/insights?${new URLSearchParams(rangeOf(period))}`,
      { cache: 'no-store' },
    ).catch(() => null);
    const data = await response?.json().catch(() => null);
    // A slower answer for an older period must not replace the current one.
    if (id !== request.current) return;
    setLoading(false);
    if (response?.ok && data) {
      setReport(data as AdsReport);
    } else {
      setReport(null);
      setError(
        data?.reconnect
          ? 'O acesso venceu ou foi retirado na Meta. Abra Conexão e clique em Reconectar.'
          : (data?.error ?? 'Não foi possível buscar os números na Meta.'),
      );
    }
  }, [adAccountId, period]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on account/period change
    void load();
  }, [load]);

  // Only campaigns that brought the result count, so the spend of a WhatsApp
  // campaign does not inflate the cost per lead of a form campaign.
  const each = (metric: 'conversations' | 'leads' | 'linkClicks', unit: string) => {
    const sources = report?.campaigns.filter((campaign) => campaign[metric] > 0) ?? [];
    const results = sources.reduce((sum, campaign) => sum + campaign[metric], 0);
    const spend = sources.reduce((sum, campaign) => sum + campaign.spend, 0);
    return results > 0 && spend > 0 ? `${money(spend / results)} por ${unit}` : undefined;
  };

  const totals = report?.totals;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Anúncios</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {state?.connection?.ad_account_name ?? 'Números das campanhas do Meta Ads'}
          </p>
        </div>
        {adAccountId && (
          <Button
            variant="outline"
            onClick={() => setShowConnection((value) => !value)}
            aria-expanded={showConnection}
          >
            <Settings2 className="mr-1.5 size-4" /> Conexão
          </Button>
        )}
      </header>

      {stateError ? (
        <p className="dash-panel p-5 text-sm text-muted-foreground">{stateError}</p>
      ) : !state ? (
        <Skeleton className="h-32 w-full" />
      ) : !adAccountId || showConnection ? (
        <MetaAdsConnection state={state} onChanged={reload} />
      ) : null}

      {adAccountId && (
        <>
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 gap-1 overflow-x-auto rounded-xl bg-muted/60 p-1 [scrollbar-width:none]">
              {PERIODS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={period === item.key}
                  onClick={() => setPeriod(item.key)}
                  className={cn(
                    'min-h-9 shrink-0 rounded-lg px-3 text-sm font-medium whitespace-nowrap',
                    period === item.key
                      ? 'bg-card text-primary shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <Button variant="ghost" size="icon" aria-label="Atualizar" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            </Button>
          </div>

          {error ? (
            <p className="dash-panel p-5 text-sm text-red-600" role="alert">
              {error}
            </p>
          ) : !report || !totals ? (
            <Skeleton className="h-72 w-full" />
          ) : (
            <div className={cn('space-y-5 transition-opacity', loading && 'opacity-50')} aria-busy={loading}>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
                <div className="max-xl:col-span-2">
                  <MetricCard title="Investido" value={money(totals.spend)} icon={Banknote} />
                </div>
                <MetricCard
                  title="Conversas iniciadas"
                  value={number.format(totals.conversations)}
                  icon={MessageCircle}
                  tone="emerald"
                  subtitle={each('conversations', 'conversa')}
                />
                <MetricCard
                  title="Leads"
                  value={number.format(totals.leads)}
                  icon={UserPlus}
                  tone="blue"
                  subtitle={each('leads', 'lead')}
                />
                <MetricCard
                  title="Cliques no link"
                  value={number.format(totals.linkClicks)}
                  icon={MousePointerClick}
                  tone="amber"
                  subtitle={each('linkClicks', 'clique')}
                />
                <MetricCard
                  title="Pessoas alcançadas"
                  value={number.format(totals.reach)}
                  icon={Eye}
                  tone="blue"
                  subtitle={`${number.format(totals.impressions)} impressões`}
                />
                <div className="max-xl:col-span-2">
                  <MetricCard
                    title="Compras"
                    value={number.format(totals.purchases)}
                    icon={ShoppingBag}
                    tone="emerald"
                    subtitle={totals.purchaseValue > 0 ? `${money(totals.purchaseValue)} em vendas` : undefined}
                  />
                </div>
              </div>

              {report.daily.length > 1 && (
                <section className="dash-panel p-5">
                  <h2 className="mb-6 text-sm font-semibold text-foreground">Investimento por dia</h2>
                  <SpendChart data={report.daily} money={money} />
                </section>
              )}

              <CampaignTable campaigns={report.campaigns} money={money} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CampaignTable({ campaigns, money }: { campaigns: AdCampaign[]; money: (value: number) => string }) {
  const withCost = (metric: number, spend: number) => (
    <>
      {number.format(metric)}
      {metric > 0 && spend > 0 && (
        <span className="block text-xs font-normal text-muted-foreground">{money(spend / metric)} cada</span>
      )}
    </>
  );
  const columns: { label: string; cell: (campaign: AdCampaign) => React.ReactNode }[] = [
    { label: 'Investido', cell: (c) => money(c.spend) },
    { label: 'Conversas', cell: (c) => withCost(c.conversations, c.spend) },
    { label: 'Leads', cell: (c) => withCost(c.leads, c.spend) },
    { label: 'Cliques', cell: (c) => withCost(c.linkClicks, c.spend) },
    { label: 'Alcance', cell: (c) => number.format(c.reach) },
    { label: 'Compras', cell: (c) => number.format(c.purchases) },
  ];

  return (
    <section className="dash-panel overflow-hidden">
      <h2 className="dash-panel-header px-5 py-4 text-sm font-semibold text-foreground">Campanhas</h2>
      {campaigns.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">Nenhuma campanha rodou neste período.</p>
      ) : (
        <>
          <div className="overflow-x-auto max-lg:hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="px-5 py-3 text-left font-medium">
                    Campanha
                  </th>
                  {columns.map((column) => (
                    <th key={column.label} scope="col" className="px-4 py-3 text-right font-medium">
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => (
                  <tr key={campaign.id} className="border-b border-border align-top last:border-0 even:bg-muted/60">
                    <th scope="row" className="px-5 py-3 text-left font-medium text-foreground">
                      <span className="block break-words">{campaign.name}</span>
                      <StatusBadge status={campaign.status} />
                    </th>
                    {columns.map((column) => (
                      <td key={column.label} className="px-4 py-3 text-right whitespace-nowrap tabular-nums text-foreground">
                        {column.cell(campaign)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border lg:hidden">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className="p-4 even:bg-muted/60">
                <p className="font-medium break-words text-foreground">{campaign.name}</p>
                <StatusBadge status={campaign.status} />
                <dl className="mt-3 grid grid-cols-3 gap-3">
                  {columns.map((column) => (
                    <div key={column.label} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{column.label}</dt>
                      <dd className="text-sm font-medium tabular-nums text-foreground">{column.cell(campaign)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
