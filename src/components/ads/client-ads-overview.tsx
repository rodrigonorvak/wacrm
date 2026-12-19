'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Loader2, RefreshCw } from 'lucide-react';

import { AdsOverview } from '@/components/ads/overview/ads-overview';
import type { LoadCreatives } from '@/components/ads/overview/creative';
import { PeriodFilter, usePeriod } from '@/components/ads/period-filter';
import { Skeleton } from '@/components/dashboard/skeleton';
import { Button } from '@/components/ui/button';
import type { AccountOverview } from '@/lib/ads-overview';

export const loadClientCreatives: LoadCreatives = async (account, ads, video) => {
  const query = new URLSearchParams({ account, ads: ads.join(','), ...(video ? { video: '1' } : {}) });
  const response = await fetch(`/api/integrations/meta-ads/creatives?${query}`, { cache: 'no-store' });
  return response.ok ? (await response.json()).creatives : [];
};

/** The ads block of the company's dashboard. Without campaigns running it is not there. */
export function ClientAdsOverview() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/integrations/meta-ads/active', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => alive && setActive(data.active === true))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return active ? <Block /> : null;
}

function Block() {
  const period = usePeriod('30');
  const { since, until } = period.range;
  const [view, setView] = useState<{ reports: AccountOverview[]; currency: string; missing: number; campaigns: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const turn = useRef(0);

  const load = useCallback(
    async (refresh: boolean) => {
      const current = ++turn.current;
      setLoading(true);
      const query = new URLSearchParams({ since, until, ...(refresh ? { refresh: '1' } : {}) });
      const response = await fetch(`/api/integrations/meta-ads/overview?${query}`, { cache: 'no-store' }).catch(() => null);
      const data = await response?.json().catch(() => null);
      // A slower answer for an older period must not replace the current one.
      if (current !== turn.current) return;
      setLoading(false);
      if (response?.ok && data) {
        setError(null);
        setView({ reports: data.accounts, currency: data.currency, missing: data.missing, campaigns: data.campaigns });
      } else {
        setView(null);
        setError(
          data?.reconnect
            ? 'O acesso venceu ou foi retirado na Meta. Reconecte em Anúncios.'
            : (data?.error ?? 'Não foi possível buscar os números na Meta.'),
        );
      }
    },
    [since, until],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on period change
    void load(false);
  }, [load]);

  const filters = (
    <>
      <PeriodFilter value={period} className="min-w-0 flex-1 sm:max-w-48 [&_[data-slot=select-trigger]]:h-11 [&_[data-slot=select-trigger]]:bg-card" />
      <Button
        variant="outline"
        size="icon"
        className="size-11 text-foreground"
        aria-label="Atualizar"
        disabled={loading}
        onClick={() => void load(true)}
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
      </Button>
    </>
  );

  return (
    <section aria-labelledby="home-ads" className="crm-page-enter max-lg:pt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="home-ads" className="text-2xl font-semibold tracking-tight text-foreground">
          Anúncios
        </h2>
        {view?.campaigns && (
          <Link
            href="/broadcasts/ads"
            className="flex min-h-11 items-center gap-1 text-sm font-semibold text-primary max-lg:text-[var(--m-pink-text)]"
          >
            Ver campanhas <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      {view && view.missing > 0 && (
        <p className="mb-3 text-sm text-muted-foreground" role="status">
          {view.missing === 1 ? 'Uma conta de anúncios não respondeu' : `${view.missing} contas de anúncios não responderam`} agora. Os números abaixo são das outras.
        </p>
      )}
      {view ? (
        <AdsOverview
          reports={view.reports}
          currency={view.currency}
          filters={filters}
          loading={loading}
          loadCreatives={loadClientCreatives}
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2.5">{filters}</div>
          {error ? (
            <p className="dash-panel p-5 text-sm text-muted-foreground" role="alert">
              {error}
            </p>
          ) : (
            <Skeleton className="h-96 w-full rounded-3xl" />
          )}
        </>
      )}
    </section>
  );
}
