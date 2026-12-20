'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Building2, Eye, Loader2, RefreshCw } from 'lucide-react';

import { AdsCompanies } from '@/components/admin/ads-companies';
import { Problems } from '@/components/admin/ads-problems';
import { AdsOverview } from '@/components/ads/overview/ads-overview';
import type { LoadCreatives } from '@/components/ads/overview/creative';
import { PeriodFilter, usePeriod } from '@/components/ads/period-filter';
import { Skeleton } from '@/components/dashboard/skeleton';
import { AppSelect } from '@/components/ui/app-select';
import { Button } from '@/components/ui/button';
import type { AccountOverview } from '@/lib/ads-overview';
import type { CrmCompany, PlatformAdAccount } from '@/lib/platform-ads';

const BLOCK = 5;
const AT_ONCE = 3;

export const loadPlatformCreatives: LoadCreatives = async (account, ads, video) => {
  const query = new URLSearchParams({ account, ads: ads.join(','), ...(video ? { video: '1' } : {}) });
  const response = await fetch(`/api/platform-admin/ads/creatives?${query}`, { cache: 'no-store' });
  return response.ok ? (await response.json()).creatives : [];
};

/** What is on screen: it only changes when the new numbers are complete. */
interface View {
  reports: AccountOverview[];
  currency: string;
  grouped: boolean;
}

/** `assign` opens the choice of who sees each account, coming from a new client. */
export function AdsOverviewPanel({ assign = false }: { assign?: boolean }) {
  const [accounts, setAccounts] = useState<PlatformAdAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [crmCompanies, setCrmCompanies] = useState<CrmCompany[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [choosing, setChoosing] = useState(assign);
  const [company, setCompany] = useState('');
  const [accountId, setAccountId] = useState('');
  const [wantedCurrency, setWantedCurrency] = useState('');
  const period = usePeriod('30');
  const { since, until } = period.range;

  const [view, setView] = useState<View | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cache = useRef(new Map<string, AccountOverview>());
  const turn = useRef(0);

  const loadAccounts = useCallback(async () => {
    const response = await fetch('/api/platform-admin/ads', { cache: 'no-store' }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok || !data) return setError('Não foi possível carregar as contas de anúncios.');
    setAccounts(data.accounts as PlatformAdAccount[]);
    setCrmCompanies(data.crmCompanies ?? []);
    setCanManage(data.canManage === true);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void loadAccounts();
  }, [loadAccounts]);

  const companies = useMemo(
    () => [...new Set((accounts ?? []).map((account) => account.company))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [accounts],
  );
  const ofCompany = useMemo(
    () => (accounts ?? []).filter((account) => !company || account.company === company),
    [accounts, company],
  );
  // Reais and dollars are never added up: one currency at a time.
  const { currencies, currency, wanted } = useMemo(() => {
    const inScope = ofCompany.filter((account) => !accountId || account.id === accountId);
    const totals = new Map<string, number>();
    for (const account of inScope) totals.set(account.currency, (totals.get(account.currency) ?? 0) + 1);
    const found = [...totals].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const chosen = found.includes(wantedCurrency) ? wantedCurrency : (found[0] ?? 'BRL');
    const ids = inScope.filter((account) => account.currency === chosen).map((account) => account.id);
    return { currencies: found, currency: chosen, wanted: ids.join(',') };
  }, [ofCompany, accountId, wantedCurrency]);
  const grouped = !company && !accountId;

  const load = useCallback(
    async (refresh: boolean) => {
      const current = ++turn.current;
      const ids = wanted.split(',').filter(Boolean);
      if (ids.length === 0) return;
      const keyOf = (id: string) => [id, since, until].join('|');
      const missing = ids.filter((id) => {
        const known = cache.current.get(keyOf(id));
        return refresh || !known || known.error;
      });
      const blocks = Array.from({ length: Math.ceil(missing.length / BLOCK) }, (_, index) =>
        missing.slice(index * BLOCK, (index + 1) * BLOCK),
      );
      let done = ids.length - missing.length;
      setError(null);
      if (blocks.length > 0) setProgress({ done, total: ids.length });
      let failed: string | null = null;
      const work = async () => {
        for (let block = blocks.shift(); block; block = blocks.shift()) {
          const query = new URLSearchParams({ since, until, accounts: block.join(','), ...(refresh ? { refresh: '1' } : {}) });
          const response = await fetch(`/api/platform-admin/ads/overview?${query}`, { cache: 'no-store' }).catch(() => null);
          const data = await response?.json().catch(() => null);
          if (response?.ok && data) {
            for (const report of data.accounts as AccountOverview[]) cache.current.set(keyOf(report.id), report);
          } else {
            failed = data?.error ?? 'Parte das contas não respondeu. Toque em Atualizar para tentar de novo.';
          }
          done += block.length;
          // Filters changed meanwhile: the newer request goes on from here.
          if (current !== turn.current) return;
          setProgress({ done, total: ids.length });
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      if (current !== turn.current) return;
      setProgress(null);
      setError(failed);
      setView({ reports: ids.flatMap((id) => cache.current.get(keyOf(id)) ?? []), currency, grouped });
    },
    [wanted, since, until, currency, grouped],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    void load(false);
  }, [load]);

  const accountById = useMemo(() => new Map((accounts ?? []).map((account) => [account.id, account])), [accounts]);
  const companyOf = useCallback((id: string) => accountById.get(id)?.company ?? '', [accountById]);
  const companiesOnScreen = useMemo(
    () => ({
      of: companyOf,
      onChoose: (name: string) => {
        setCompany(name);
        setAccountId('');
      },
    }),
    [companyOf],
  );

  if (!accounts) {
    return error ? (
      <p className="dash-panel p-5 text-sm text-red-600" role="alert">
        {error}
      </p>
    ) : (
      <Skeleton className="h-96 w-full rounded-3xl" />
    );
  }
  if (accounts.length === 0) {
    return (
      <div className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
        <p>Nenhuma conta de anúncios por aqui ainda.</p>
        <Link href="/central/anuncios/campanhas" className="mt-2 inline-block font-medium text-primary hover:underline">
          Ir para Campanhas
        </Link>
      </div>
    );
  }

  const filters = (
    <>
      <div className="relative w-full sm:w-64">
        <AppSelect
          aria-label="Empresa"
          className="h-11 bg-card pl-10 font-medium"
          value={company}
          onChange={(value) => {
            setCompany(value);
            setAccountId('');
          }}
        >
          <option value="">Todas as empresas</option>
          {companies.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </AppSelect>
        <Building2 className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-primary" />
      </div>
      {company && ofCompany.length > 1 && (
        <div className="w-full sm:w-56">
          <AppSelect aria-label="Conta de anúncios" className="h-11 bg-card" value={accountId} onChange={setAccountId}>
            <option value="">Todas as contas</option>
            {ofCompany.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </AppSelect>
        </div>
      )}
      <PeriodFilter value={period} className="min-w-0 flex-1 sm:max-w-48 [&_[data-slot=select-trigger]]:h-11 [&_[data-slot=select-trigger]]:bg-card" />
      {currencies.length > 1 && (
        <div className="w-24">
          <AppSelect aria-label="Moeda" className="h-11 bg-card" value={currency} onChange={setWantedCurrency}>
            {currencies.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </AppSelect>
        </div>
      )}
      <Button
        variant="outline"
        size="icon"
        className="size-11 text-foreground"
        aria-label="Atualizar"
        disabled={progress !== null}
        onClick={() => void load(true)}
      >
        {progress ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
      </Button>
      {canManage && (
        <Button variant="outline" className="h-11 text-foreground" onClick={() => setChoosing(true)}>
          <Eye className="mr-1.5 size-4" /> Quem vê
        </Button>
      )}
    </>
  );

  const problems = (view?.reports ?? [])
    .filter((report) => report.error)
    .map((report) => ({
      name: accountById.get(report.id)?.name ?? report.id,
      message: report.error ?? '',
      reconnect: !!report.reconnect,
    }));

  return (
    <div className="space-y-4">
      {view ? (
        <AdsOverview
          reports={view.reports}
          currency={view.currency}
          filters={filters}
          loading={progress !== null}
          loadCreatives={loadPlatformCreatives}
          companies={view.grouped ? companiesOnScreen : undefined}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">{filters}</div>
          <Skeleton className="h-[32rem] w-full rounded-3xl" />
        </>
      )}
      {progress && progress.total > BLOCK && (
        <p className="text-center text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {progress.done} de {progress.total} contas
        </p>
      )}
      {canManage && (
        <AdsCompanies
          open={choosing}
          onOpenChange={setChoosing}
          accounts={accounts}
          companies={crmCompanies}
          onChanged={async () => {
            // The names of the companies change with the choice, and so do their sales.
            cache.current.clear();
            setCompany('');
            setAccountId('');
            await loadAccounts();
            await load(false);
          }}
        />
      )}
      <Problems items={error ? [...problems, { name: 'Números', message: error, reconnect: false }] : problems} />
    </div>
  );
}
