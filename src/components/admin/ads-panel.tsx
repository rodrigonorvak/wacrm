'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Settings2,
  ShoppingBag,
  SlidersHorizontal,
  UserPlus,
  X,
} from 'lucide-react';

import { AdsControlSheet, MAX_ITEMS, type ControlItem } from '@/components/admin/ads-control-sheet';
import { AdsPortfolios, type AdsLogin } from '@/components/admin/ads-portfolios';
import { loadPlatformCreatives } from '@/components/admin/ads-overview-panel';
import { Problems } from '@/components/admin/ads-problems';
import { AdsTable, countOf, money } from '@/components/admin/ads-table';
import { MobileAds } from '@/components/ads/mobile-ads';
import { PeriodFilter, usePeriod } from '@/components/ads/period-filter';
import { MetricCard } from '@/components/dashboard/metric-card';
import { Skeleton } from '@/components/dashboard/skeleton';
import { AppSelect } from '@/components/ui/app-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import {
  costPerConversation,
  costPerLead,
  insideSelection,
  NO_SELECTION,
  select,
  statusOf,
  totalsByCurrency,
  type AdTotals,
  type Selection,
  type StatusGroup,
} from '@/lib/ads-table';
import { levelOf, openStep, selectionOf, type TrailStep } from '@/lib/ads-trail';
import { useIsPhone } from '@/hooks/use-is-phone';
import type { ControlState } from '@/lib/ads-control';
import type { AdLevel } from '@/lib/meta-ads';
import type { AccountReport, AdsManager, AdsWarning, PlatformAdAccount, PlatformAdsConnection } from '@/lib/platform-ads';
import { cn } from '@/lib/utils';

const LEVELS: { key: AdLevel; label: string }[] = [
  { key: 'account', label: 'Contas' },
  { key: 'campaign', label: 'Campanhas' },
  { key: 'adset', label: 'Conjuntos' },
  { key: 'ad', label: 'Anúncios' },
];

/** The server keeps the numbers this long, and each server keeps its own. */
const KEPT_MS = 5 * 60_000;
/** Accounts per request: the table fills as each block arrives. */
const BLOCK = 10;
const STALE_MS = 6 * 3_600_000;
const number = new Intl.NumberFormat('pt-BR');

interface Overview {
  login: AdsLogin | null;
  /** False for a traffic manager: sees only the accounts handed to them. */
  canManage: boolean;
  managers: AdsManager[];
  connections: PlatformAdsConnection[];
  accounts: PlatformAdAccount[];
}

export function AdsPanel() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<AdsWarning[]>([]);
  const [showPortfolios, setShowPortfolios] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const isPhone = useIsPhone();
  const [outside, setLevel] = useState<AdLevel>('account');
  const [marks, setSelection] = useState<Selection>(NO_SELECTION);
  // The phone opens one thing at a time instead of marking rows.
  const [trail, setTrail] = useState<TrailStep[]>([]);
  const level = isPhone ? levelOf(trail, outside) : outside;
  const selection = useMemo(() => (isPhone ? selectionOf(trail) : marks), [isPhone, trail, marks]);
  const period = usePeriod('today');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<StatusGroup | ''>('');
  const [accountId, setAccountId] = useState('');
  const [company, setCompany] = useState('');
  const [manager, setManager] = useState('');
  const [all, setAll] = useState(false);

  // One entry per account, level and period, so going back to a tab is instant.
  const [reports, setReports] = useState<Record<string, AccountReport>>({});
  const reportsRef = useRef(reports);
  const request = useRef(0);
  const [loading, setLoading] = useState(false);
  // Accounts changed here a moment ago: what the server kept about them is old.
  const changedAt = useRef(new Map<string, number>());
  const [control, setControl] = useState<{ open: boolean; items: ControlItem[] }>({ open: false, items: [] });
  const [adMarks, setAdMarks] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const { since, until } = period.range;
  const listsAll = all && level !== 'account';
  const keyOf = useCallback(
    (id: string) => [id, level, since, until, listsAll].join('|'),
    [level, since, until, listsAll],
  );

  const loadOverview = useCallback(async (): Promise<Overview | null> => {
    const response = await fetch('/api/platform-admin/ads', { cache: 'no-store' }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (response?.ok && data) {
      setOverview(data as Overview);
      setOverviewError(null);
      return data as Overview;
    }
    setOverviewError(
      response?.status === 403
        ? 'Você não tem acesso às contas de anúncios.'
        : 'Não foi possível carregar as contas de anúncios.',
    );
    return null;
  }, []);

  const sync = useCallback(async () => {
    const response = await fetch('/api/platform-admin/ads/sync', { method: 'POST' }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setWarnings(
      response?.ok && data
        ? (data.warnings as AdsWarning[])
        : [{ name: 'Lista de contas', message: 'não foi possível atualizar agora.', reconnect: false }],
    );
    await loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void (async () => {
      const data = await loadOverview();
      const old = data?.accounts.some(
        (account) => !account.syncedAt || Date.now() - Date.parse(account.syncedAt) > STALE_MS,
      );
      if (old && data?.canManage) await sync();
    })();
  }, [loadOverview, sync]);

  const accounts = useMemo(() => overview?.accounts ?? [], [overview]);
  const companies = useMemo(
    () => [...new Set(accounts.map((account) => account.company))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [accounts],
  );
  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const wantedIds = useMemo(
    () =>
      accounts
        .filter((account) => !accountId || account.id === accountId)
        .filter((account) => !company || account.company === company)
        .filter((account) => !manager || (account.managerId ?? 'none') === manager)
        .filter((account) => level === 'account' || !selection.account.length || selection.account.includes(account.id))
        .map((account) => account.id),
    [accounts, accountId, company, manager, level, selection.account],
  );
  const wantedKey = wantedIds.join(',');

  const load = useCallback(
    async (refresh: boolean) => {
      const turn = ++request.current;
      const ids = wantedKey.split(',').filter((id) => {
        const known = reportsRef.current[keyOf(id)];
        return id && (refresh || !known || known.error);
      });
      setLoadError(null);
      setLoading(ids.length > 0);
      for (let at = 0; at < ids.length; at += BLOCK) {
        const block = ids.slice(at, at + BLOCK);
        const query = new URLSearchParams({ level, since, until, accounts: block.join(',') });
        if (listsAll) query.set('all', '1');
        if (refresh || block.some((id) => Date.now() - (changedAt.current.get(id) ?? 0) < KEPT_MS)) query.set('refresh', '1');
        const response = await fetch(`/api/platform-admin/ads/report?${query}`, { cache: 'no-store' }).catch(() => null);
        const data = await response?.json().catch(() => null);
        if (response?.ok && data) {
          const next = { ...reportsRef.current };
          for (const report of data.accounts as AccountReport[]) next[keyOf(report.id)] = report;
          reportsRef.current = next;
          setReports(next);
        } else if (turn === request.current) {
          setLoadError(data?.error ?? 'parte das contas não respondeu. Clique em Atualizar para tentar de novo.');
        }
        // Filters changed meanwhile: the newer request goes on from here.
        if (turn !== request.current) return;
      }
      setLoading(false);
    },
    [wantedKey, keyOf, level, since, until, listsAll],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    void load(false);
  }, [load]);

  const refresh = async () => {
    setLoading(true);
    if (overview?.canManage) await sync();
    else await loadOverview();
    await load(true);
  };

  const manage = (items: ControlItem[]) => setControl({ open: true, items });
  const canChange = (id: string) => accountById.get(id)?.source === 'platform';

  /** Shows the change at once and drops what the other tabs had about those accounts. */
  const onChanged = (states: ControlState[], complete: boolean) => {
    // Changed from inside it, or without an answer: the rows on screen are read again.
    const readAgain = !complete || control.items.some((item) => item.level !== level);
    const touched = new Set(control.items.map((item) => item.accountId));
    for (const id of touched) changedAt.current.set(id, Date.now());
    const byId = new Map(states.map((state) => [state.id, state]));
    const current = new Set([...touched].map(keyOf));
    const next: Record<string, AccountReport> = {};
    for (const [key, report] of Object.entries(reportsRef.current)) {
      if (!touched.has(report.id)) next[key] = report;
      else if (current.has(key) && !readAgain) {
        next[key] = {
          ...report,
          rows: report.rows.map((row) => {
            const state = byId.get(row.id);
            if (!state) return row;
            const budget = state.budget && { kind: state.budget.kind, value: state.budget.value / state.units };
            return { ...row, status: state.status, budget };
          }),
        };
      }
    }
    reportsRef.current = next;
    setReports(next);
    if (readAgain) void load(false);
  };

  const loaded = wantedIds.flatMap((id) => reports[keyOf(id)] ?? []);
  const search = name.trim().toLocaleLowerCase('pt-BR');
  const rows = loaded
    .flatMap((report) => report.rows)
    .map((row) => {
      if (level !== 'account') return row;
      const account = accountById.get(row.id);
      return { ...row, name: account?.name ?? row.id, status: String(account?.status ?? '') };
    })
    .filter((row) => all || row.spend > 0)
    .filter((row) => insideSelection(row, level, selection))
    .filter((row) => !status || statusOf(row, level).group === status)
    .filter((row) => !search || row.name.toLocaleLowerCase('pt-BR').includes(search));
  const accountOf = (id: string) => accountById.get(id) ?? { name: id, company: '', currency: 'BRL' };
  const totals = totalsByCurrency(rows, (id) => accountOf(id).currency);
  const tableMarks = level === 'ad' ? adMarks : level === 'account' ? [] : selection[level];
  const toChange: ControlItem[] =
    level === 'account'
      ? []
      : rows
          .filter((row) => tableMarks.includes(row.id) && canChange(row.accountId))
          .map((row) => ({ level, id: row.id, accountId: row.accountId, name: row.name }));
  const failed = loaded.filter((report) => report.error);
  const updatedAt = loaded.length > 0 ? Math.min(...loaded.map((report) => report.updatedAt)) : null;
  const activeFilters = [search, status, accountId, company, manager, all].filter(Boolean).length;

  const clearFilters = () => {
    setName('');
    setStatus('');
    setAccountId('');
    setCompany('');
    setManager('');
    setAll(false);
  };

  const nothing = (
    <div className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
      <p>
        {activeFilters > 0
          ? 'Nada encontrado com esses filtros.'
          : 'Nada gastou neste período. Escolha outro período ou mostre também o que não teve gasto.'}
      </p>
      {activeFilters > 0 && (
        <Button variant="outline" className="mt-3" onClick={clearFilters}>
          Limpar filtros
        </Button>
      )}
    </div>
  );

  const filters = (
    <>
      <Field label="Nome">
        <span className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Filtrar por nome"
            aria-label="Filtrar por nome"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </span>
      </Field>
      <Field label="Status">
        <AppSelect aria-label="Status" value={status} onChange={(value) => setStatus(value as StatusGroup | '')}>
          <option value="">Qualquer</option>
          <option value="active">Ativos</option>
          <option value="paused">Pausados</option>
          <option value="issue">Com problema</option>
          <option value="other">Outros</option>
        </AppSelect>
      </Field>
      <Field label="Conta de anúncios">
        <AppSelect aria-label="Conta de anúncios" value={accountId} onChange={setAccountId}>
          <option value="">Todas</option>
          {accounts
            .filter((account) => !company || account.company === company)
            .filter((account) => !manager || (account.managerId ?? 'none') === manager)
            .map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
        </AppSelect>
      </Field>
      <Field label="Empresa">
        <AppSelect
          aria-label="Empresa"
          value={company}
          onChange={(value) => {
            setCompany(value);
            setAccountId('');
          }}
        >
          <option value="">Todas</option>
          {companies.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </AppSelect>
      </Field>
      {overview?.canManage && (
        <Field label="Gestor">
          <AppSelect
            aria-label="Gestor"
            value={manager}
            onChange={(value) => {
              setManager(value);
              setAccountId('');
            }}
          >
            <option value="">Todos</option>
            <option value="none">Sem gestor</option>
            {overview.managers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </AppSelect>
        </Field>
      )}
      <label className="flex min-h-9 items-center gap-2 self-end text-sm text-foreground">
        <Switch checked={all} onCheckedChange={setAll} />
        Mostrar também sem gasto
      </label>
    </>
  );

  if (overviewError) {
    return (
      <p className="dash-panel p-5 text-sm text-red-600" role="alert">
        {overviewError}
      </p>
    );
  }
  if (!overview) return <Skeleton className="h-72 w-full" />;

  const hasAccounts = accounts.length > 0;

  return (
    <div className="space-y-5">
      <div className={cn('flex flex-wrap items-center justify-between gap-3', isPhone && trail.length > 0 && 'hidden')}>
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            {hasAccounts
              ? `${countOf(accounts.length, 'account')} de anúncios`
              : overview.canManage
                ? 'Todas as contas de anúncios em um lugar só'
                : 'Nenhuma conta foi passada para você ainda'}
          </p>
        </div>
        {hasAccounts && overview.canManage && (
          <Button variant="outline" className="text-foreground" aria-expanded={showPortfolios} onClick={() => setShowPortfolios((value) => !value)}>
            <Settings2 className="mr-1.5 size-4" /> Portfólios
          </Button>
        )}
      </div>

      {!hasAccounts && !overview.canManage && (
        <p className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
          Assim que o dono passar uma conta de anúncios para você, ela aparece aqui.
        </p>
      )}

      {overview.canManage && (!hasAccounts || showPortfolios) && (
        <AdsPortfolios
          login={overview.login}
          connections={overview.connections}
          onChanged={async () => {
            setWarnings([]);
            await loadOverview();
          }}
        />
      )}

      {hasAccounts && (
        <>
          <div className={cn('text-foreground', !isPhone && 'dash-panel space-y-4 p-4')}>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted/60 p-1 max-lg:hidden" role="group" aria-label="Nível">
              {LEVELS.map((item) => {
                const marks = item.key === 'ad' ? 0 : selection[item.key].length;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={level === item.key}
                    onClick={() => setLevel(item.key)}
                    className={cn(
                      'relative flex min-h-10 min-w-0 items-center justify-center rounded-lg px-1 text-[13px] font-medium sm:text-sm',
                      level === item.key
                        ? 'bg-card text-primary shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                    {marks > 0 && (
                      <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground max-sm:absolute max-sm:-top-1 max-sm:right-0 sm:ml-1.5">
                        {marks}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PeriodFilter
                value={period}
                className="min-w-0 flex-1 sm:max-w-52 max-lg:[&_[data-slot=select-trigger]]:h-11 max-lg:[&_[data-slot=select-trigger]]:bg-card"
              />
              <Button variant="outline" className="h-11 border-0 bg-card lg:hidden" onClick={() => setShowFilters(true)}>
                <SlidersHorizontal className="mr-1.5 size-4" />
                Filtros{activeFilters > 0 && ` (${activeFilters})`}
              </Button>
              <div className="flex items-center gap-3 sm:ml-auto">
                {updatedAt && (
                  <span className="text-xs text-muted-foreground max-sm:hidden">Atualizado às {hour(updatedAt)}</span>
                )}
                <Button className="h-9 max-lg:size-11 max-lg:p-0" onClick={() => void refresh()} disabled={loading} aria-label="Atualizar">
                  {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  <span className="ml-1.5 max-sm:hidden">Atualizar</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 max-lg:hidden">
              {filters}
            </div>

            {!isPhone && <Marks level={level} selection={selection} onClear={() => setSelection(NO_SELECTION)} />}
          </div>

          <Sheet open={showFilters} onOpenChange={setShowFilters}>
            <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto">
              <SheetHeader className="pb-0">
                <SheetTitle>Filtros</SheetTitle>
              </SheetHeader>
              <div className="grid gap-4 px-4">{filters}</div>
              <div className="flex gap-2 p-4 pt-0">
                <Button variant="outline" className="h-10 flex-1" onClick={clearFilters}>
                  Limpar
                </Button>
                <Button className="h-10 flex-1" onClick={() => setShowFilters(false)}>
                  Ver {countOf(rows.length, level)}
                </Button>
              </div>
            </SheetContent>
          </Sheet>

          <Problems
            items={[
              ...warnings,
              ...failed.map((report) => ({
                name: accountOf(report.id).name,
                message: report.error ?? '',
                reconnect: !!report.reconnect,
              })),
              ...(loadError ? [{ name: 'Números', message: loadError, reconnect: false }] : []),
            ]}
          />

          {isPhone ? (
            <MobileAds
              level={level}
              levels={LEVELS.map((item) => item.key)}
              trail={trail}
              rows={rows}
              totals={totals}
              loading={loading}
              search={name}
              onSearch={setName}
              onLevel={setLevel}
              onOpen={(row) => {
                if (level === 'ad') return;
                // The name looked for belongs to this level, not to the next one.
                setName('');
                setTrail(openStep(trail, level, row));
                toTop();
              }}
              onBack={() => {
                setName('');
                setTrail(trail.slice(0, -1));
                toTop();
              }}
              accountOf={accountOf}
              loadCreatives={loadPlatformCreatives}
              empty={nothing}
              manage={{ can: canChange, onManage: manage, max: MAX_ITEMS }}
            />
          ) : loading && rows.length === 0 ? (
            <Skeleton className="h-72 w-full" />
          ) : (
            <div className={cn('space-y-5 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
              <Summary totals={totals} />
              {level !== 'account' && tableMarks.length > 0 && (
                <div className="dash-panel flex flex-wrap items-center gap-3 px-4 py-3 text-sm text-foreground">
                  <span className="mr-auto">
                    {toChange.length === 0
                      ? 'O que foi marcado é de conta conectada pelo cliente, que a Central só lê.'
                      : toChange.length > MAX_ITEMS
                        ? `Marque até ${MAX_ITEMS} por vez para alterar.`
                        : `${countOf(toChange.length, level)} para alterar`}
                  </span>
                  <Button disabled={toChange.length === 0 || toChange.length > MAX_ITEMS} onClick={() => manage(toChange)}>
                    <SlidersHorizontal className="mr-1.5 size-4" />
                    {level === 'ad' ? 'Pausar ou ativar' : 'Pausar, ativar ou mudar orçamento'}
                  </Button>
                </div>
              )}
              {rows.length === 0 ? (
                nothing
              ) : (
                <AdsTable
                  key={level}
                  rows={rows}
                  totals={totals}
                  level={level}
                  accountOf={accountOf}
                  selected={level === 'ad' ? adMarks : selection[level]}
                  onSelect={level === 'ad' ? setAdMarks : (ids) => setSelection(select(selection, level, ids))}
                />
              )}
            </div>
          )}

          <AdsControlSheet
            items={control.items}
            open={control.open}
            onOpenChange={(open) => setControl((current) => ({ ...current, open }))}
            onChanged={onChanged}
          />
        </>
      )}
    </div>
  );
}

const toTop = () => document.querySelector('.app-canvas')?.scrollTo({ top: 0 });
const hour = (at: number) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

/** Says why the table is shorter: marks made in the levels above. */
function Marks({ level, selection, onClear }: { level: AdLevel; selection: Selection; onClear: () => void }) {
  const parts = (['account', 'campaign', 'adset'] as const)
    .filter((item) => selection[item].length > 0)
    .map((item) => countOf(selection[item].length, item));
  if (parts.length === 0) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-foreground">
      <span className="min-w-0">
        {level === 'account' ? 'Marcado: ' : 'Filtrando pelo que foi marcado: '}
        {parts.join(', ')}
      </span>
      <Button variant="ghost" size="sm" onClick={onClear}>
        <X className="mr-1 size-3.5" /> Limpar
      </Button>
    </div>
  );
}

function Summary({ totals }: { totals: AdTotals[] }) {
  if (totals.length === 0) return null;
  const [main, ...others] = totals;
  const sum = (key: 'conversations' | 'leads' | 'purchases') =>
    number.format(totals.reduce((total, item) => total + item[key], 0));
  // A cost is money, so with two currencies each one shows its own.
  const perCurrency = (value: (total: AdTotals) => number | null, unit: string) => {
    const parts = totals.flatMap((total) => {
      const amount = value(total);
      return amount === null ? [] : [money(amount, total.currency)];
    });
    return parts.length > 0 ? `${parts.join(' e ')} ${unit}` : undefined;
  };
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <div className="max-xl:col-span-2">
        <MetricCard
          title="Gasto"
          value={money(main.spend, main.currency)}
          icon={Banknote}
          subtitle={others.length > 0 ? `e ${others.map((item) => money(item.spend, item.currency)).join(' e ')}` : undefined}
        />
      </div>
      <MetricCard
        title="Conversas"
        value={sum('conversations')}
        icon={MessageCircle}
        subtitle={perCurrency(costPerConversation, 'por conversa')}
      />
      <MetricCard
        title="Leads"
        value={sum('leads')}
        icon={UserPlus}
        subtitle={perCurrency(costPerLead, 'por lead')}
      />
      <div className="max-xl:col-span-2">
        <MetricCard
          title="Compras"
          value={sum('purchases')}
          icon={ShoppingBag}
          subtitle={perCurrency((total) => total.purchaseValue || null, 'em vendas')}
        />
      </div>
    </div>
  );
}
