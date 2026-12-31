'use client';

import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react';

import { Creative, Thumb, useCreatives, type LoadCreatives } from '@/components/ads/overview/creative';
import { cash, count, percent } from '@/components/ads/overview/format';
import styles from '@/components/ads/overview/overview.module.css';
import { Skeleton } from '@/components/dashboard/skeleton';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cpm, ctr, roas, statusOf, type AdNumbers, type AdTotals } from '@/lib/ads-table';
import { mainResult, type TrailStep } from '@/lib/ads-trail';
import type { AdLevel, AdRow } from '@/lib/meta-ads';
import { cn } from '@/lib/utils';

const PAGE = 30;
const ONE: Record<AdLevel, string> = { account: 'Conta', campaign: 'Campanha', adset: 'Conjunto', ad: 'Anúncio' };
const MANY: Record<AdLevel, string> = {
  account: 'Contas',
  campaign: 'Campanhas',
  adset: 'Conjuntos',
  ad: 'Anúncios',
};
const DOT = { active: 'bg-emerald-500', paused: 'bg-muted-foreground/40', issue: 'bg-amber-500', other: 'bg-muted-foreground/40' };

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

function figuresOf(row: AdNumbers, currency: string): [string, string][] {
  const dash = (value: number | null, text: (value: number) => string) => (value === null ? '—' : text(value));
  const sold = row.purchaseValue > 0;
  return [
    ['Impressões', count(row.impressions)],
    ['Cliques', count(row.linkClicks)],
    ['CTR', dash(ctr(row), percent)],
    ['CPM', dash(cpm(row), (value) => cash(value, currency, true))],
    ...(row.conversations > 0 ? [['Conversas', count(row.conversations)] as [string, string]] : []),
    ...(row.leads > 0 ? [['Leads', count(row.leads)] as [string, string]] : []),
    ...(row.purchases > 0 ? [['Compras', count(row.purchases)] as [string, string]] : []),
    ...(sold
      ? ([
          ['Faturamento', cash(row.purchaseValue, currency)],
          ['ROAS', dash(roas(row), (value) => value.toFixed(2).replace('.', ','))],
        ] as [string, string][])
      : []),
  ];
}

function Figures({ row, currency, className }: { row: AdNumbers; currency: string; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-3 gap-x-3 gap-y-4', className)}>
      {figuresOf(row, currency).map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="truncate text-[13px] text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 truncate text-[16px] font-semibold tracking-tight text-foreground tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Spend, result and its cost. With two currencies, the bigger one. */
function Totals({ total, others }: { total: AdTotals; others: AdTotals[] }) {
  const [open, setOpen] = useState(false);
  const result = mainResult(total);
  const tile = 'min-w-0 rounded-[22px] px-3 py-3';
  const label = 'truncate text-[12px]';
  const value = 'mt-1 truncate text-[17px] leading-tight font-semibold tracking-tight tabular-nums';
  return (
    <section>
      <div className="crm-stagger grid grid-cols-[1.2fr_0.92fr_1.1fr] gap-2">
        <div className={cn(tile, 'bg-primary text-white')}>
          <p className={cn(label, 'text-white/85')}>Gasto</p>
          <p className={value}>{cash(total.spend, total.currency)}</p>
        </div>
        <div className={cn(tile, 'bg-card text-foreground')}>
          <p className={cn(label, 'text-muted-foreground')}>{capital(result.many)}</p>
          <p className={value}>{count(result.count)}</p>
        </div>
        <div className={cn(tile, 'bg-card text-foreground')}>
          <p className={cn(label, 'text-muted-foreground')}>Por {result.one}</p>
          <p className={value}>{result.cost === null ? '—' : cash(result.cost, total.currency, true)}</p>
        </div>
      </div>
      {others.length > 0 && (
        <p className="mt-2 px-1 text-[13px] text-muted-foreground tabular-nums">
          Mais {others.map((item) => cash(item.spend, item.currency)).join(' e ')} em outra moeda.
        </p>
      )}
      <div className="mt-2 rounded-[22px] bg-card">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 w-full items-center justify-between px-4 text-[14px] font-medium text-foreground"
        >
          Todos os números
          <ChevronDown className={cn('size-[18px] text-muted-foreground transition-transform duration-300', open && 'rotate-180')} />
        </button>
        <div
          inert={!open}
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="overflow-hidden">
            <Figures row={total} currency={total.currency} className="px-4 pt-1 pb-4" />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Changing campaigns. Only the Central passes it: clients just read. */
export interface ManageAds {
  /** Accounts of a portfolio of ours. The ones a client connected are only read. */
  can: (accountId: string) => boolean;
  onManage: (items: ManagedAd[]) => void;
  /** How many go in one turn. */
  max: number;
}

export interface ManagedAd {
  level: Exclude<AdLevel, 'account'>;
  id: string;
  accountId: string;
  name: string;
}

const round =
  'flex size-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 [-webkit-tap-highlight-color:transparent]';

/**
 * Ads on the phone: one tap opens what is inside (campaign, ad set, ad) and
 * the last one opens the creative itself.
 */
export function MobileAds({
  level,
  levels,
  trail,
  rows,
  totals,
  loading,
  search,
  onSearch,
  onLevel,
  onOpen,
  onBack,
  accountOf,
  loadCreatives,
  empty,
  manage,
}: {
  level: AdLevel;
  /** Levels offered outside, before opening anything. */
  levels: AdLevel[];
  trail: TrailStep[];
  rows: AdRow[];
  totals: AdTotals[];
  loading: boolean;
  search: string;
  onSearch: (text: string) => void;
  onLevel: (level: AdLevel) => void;
  onOpen: (row: AdRow) => void;
  onBack: () => void;
  accountOf: (id: string) => { name: string; company?: string; currency: string };
  loadCreatives: LoadCreatives;
  empty: ReactNode;
  manage?: ManageAds;
}) {
  const [page, setPage] = useState({ key: '', limit: PAGE });
  const [ad, setAd] = useState<AdRow | null>(null);
  const [adOpen, setAdOpen] = useState(false);
  const [picking, setPicking] = useState<{ key: string; ids: string[] } | null>(null);
  const here = trail.at(-1);
  const place = `${level}|${trail.map((step) => step.id).join('|')}`;
  const limit = page.key === place ? page.limit : PAGE;

  const sorted = [...rows].sort((a, b) => b.spend - a.spend);
  const shown = sorted.slice(0, limit);
  const max = Math.max(1, sorted[0]?.spend ?? 0);
  const creatives = useCreatives(
    loadCreatives,
    level === 'ad' ? shown.map((row) => ({ accountId: row.accountId, adId: row.id })) : [],
  );
  const manageLevel = manage && level !== 'account' ? level : null;
  const canManage = (row: AdRow) => !!manageLevel && !!manage?.can(row.accountId);
  const available = sorted.filter(canManage);
  // Marks belong to the list where they were made.
  const marks = picking?.key === place ? picking.ids : null;
  const marked = available.filter((row) => marks?.includes(row.id));
  const toItems = (list: AdRow[]): ManagedAd[] =>
    manageLevel ? list.map((row) => ({ level: manageLevel, id: row.id, accountId: row.accountId, name: row.name })) : [];
  const toggle = (id: string) =>
    marks &&
    setPicking({
      key: place,
      ids: marks.includes(id)
        ? marks.filter((item) => item !== id)
        : marked.length < (manage?.max ?? 0)
          ? [...marks, id]
          : marks,
    });
  const parents = trail.slice(0, -1).map((step) => step.name);

  return (
    <div
      key={place}
      className={cn(
        'space-y-3 duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] animate-in fade-in-0 motion-reduce:animate-none',
        here ? 'slide-in-from-right-8' : 'slide-in-from-left-8',
      )}
    >
      {here ? (
        <header className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Voltar"
            onClick={onBack}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-card text-foreground transition-transform active:scale-95"
          >
            <ArrowLeft className="size-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-[13px] text-muted-foreground">{[ONE[here.level], ...parents].join(' · ')}</p>
            <h2 className="line-clamp-2 text-[19px] leading-tight font-semibold tracking-tight break-words text-foreground">
              {here.name}
            </h2>
          </div>
          {manage && here.level !== 'account' && manage.can(here.accountId) && (
            <button
              type="button"
              aria-label={`Alterar ${here.name}`}
              onClick={() =>
                here.level !== 'account' &&
                manage.onManage([{ level: here.level, id: here.id, accountId: here.accountId, name: here.name }])
              }
              className={cn(round, 'ml-auto bg-card text-foreground')}
            >
              <SlidersHorizontal className="size-[18px]" />
            </button>
          )}
        </header>
      ) : (
        <div role="group" aria-label="Ver por" className="m-scroll-x -mx-4 flex gap-2 overflow-x-auto px-4">
          {levels.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === level}
              onClick={() => onLevel(item)}
              className={cn(
                'h-11 shrink-0 rounded-full px-4 text-[14px] font-medium transition-[background-color,color,transform] active:scale-95',
                item === level ? 'bg-primary text-white' : 'bg-card text-foreground',
              )}
            >
              {MANY[item]}
            </button>
          ))}
        </div>
      )}

      {totals.length > 0 && <Totals total={totals[0]} others={totals.slice(1)} />}

      {(search || rows.length > 6) && (
        <div className="relative">
          <Search className="absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder={`Buscar ${ONE[level].toLowerCase()}`}
            aria-label={`Buscar ${ONE[level].toLowerCase()}`}
            className="h-12 w-full rounded-full bg-card pr-12 pl-11 text-[16px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/50"
          />
          {search && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => onSearch('')}
              className="absolute top-0 right-0 flex size-12 items-center justify-center text-muted-foreground"
            >
              <X className="size-[18px]" />
            </button>
          )}
        </div>
      )}

      {rows.length > 0 && (here || available.length > 1) && (
        <div className="flex min-h-9 items-center justify-between gap-3 px-1">
          <p className="text-[15px] font-semibold text-foreground">
            {rows.length === 1 ? `1 ${ONE[level].toLowerCase()}` : `${count(rows.length)} ${MANY[level].toLowerCase()}`}
          </p>
          {available.length > 1 && (
            <button
              type="button"
              onClick={() => setPicking(marks ? null : { key: place, ids: [] })}
              className="-mr-2 h-11 rounded-full px-3 text-[15px] font-medium text-primary active:opacity-70"
            >
              {marks ? 'Cancelar' : 'Selecionar'}
            </button>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-28 w-full rounded-[24px]" />
            ))}
          </div>
        ) : (
          empty
        )
      ) : (
        <ul className={cn('crm-stagger space-y-2.5 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
          {shown.map((row) => {
            const account = accountOf(row.accountId);
            const status = statusOf(row, level);
            const result = mainResult(row);
            const note = level === 'account' ? account.company : here ? '' : account.company && account.name;
            return (
              <li
                key={row.id}
                className={cn(
                  'flex items-center rounded-[24px] bg-card',
                  marks?.includes(row.id) && 'ring-2 ring-primary ring-inset',
                  marks && !canManage(row) && 'opacity-50',
                )}
              >
                <button
                  type="button"
                  aria-pressed={marks ? marks.includes(row.id) : undefined}
                  disabled={!!marks && !canManage(row)}
                  onClick={() => {
                    if (marks) return toggle(row.id);
                    if (level !== 'ad') return onOpen(row);
                    setAd(row);
                    setAdOpen(true);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-[24px] p-3.5 text-left tabular-nums transition-transform active:scale-[0.985] [-webkit-tap-highlight-color:transparent]"
                >
                  {marks && (
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
                        marks.includes(row.id) ? 'border-primary bg-primary text-white' : 'border-muted-foreground/40',
                      )}
                    >
                      {marks.includes(row.id) && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                  )}
                  {level === 'ad' && <Thumb creative={creatives[row.id]} className="h-[76px] w-[60px] shrink-0 self-start rounded-[14px]" />}
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[16px] leading-tight font-semibold break-words text-foreground">
                      {row.name}
                    </span>
                    <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[status.group])} />
                      <span className="truncate">{[status.label, note].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="mt-2.5 flex items-end justify-between gap-3">
                      <span className="text-[19px] leading-tight font-semibold tracking-tight text-foreground">
                        {cash(row.spend, account.currency)}
                      </span>
                      <span className="text-right text-[13px] leading-snug text-muted-foreground">
                        <span className="block text-[14px] font-semibold text-foreground">
                          {count(result.count)} {result.count === 1 ? result.one : result.many}
                        </span>
                        {result.cost !== null && `${cash(result.cost, account.currency, true)} cada`}
                      </span>
                    </span>
                    <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${(row.spend / max) * 100}%` }} />
                    </span>
                  </span>
                  {!marks && !canManage(row) && (
                    <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
                  )}
                </button>
                {!marks && canManage(row) && (
                  <button
                    type="button"
                    aria-label={`Alterar ${row.name}`}
                    onClick={() => manage?.onManage(toItems([row]))}
                    className={cn(round, 'mr-2.5 bg-muted text-foreground')}
                  >
                    <SlidersHorizontal className="size-[18px]" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {sorted.length > limit && (
        <button
          type="button"
          onClick={() => setPage({ key: place, limit: limit + PAGE })}
          className="mx-auto flex h-11 items-center rounded-full bg-card px-5 text-[14px] font-medium text-foreground active:scale-95"
        >
          Mostrar mais ({count(sorted.length - limit)})
        </button>
      )}

      {marks && (
        <div className="sticky bottom-[calc(1rem+var(--admin-bar,0px)+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-full bg-popover p-1.5 pl-5 text-popover-foreground shadow-float">
          <button
            type="button"
            onClick={() =>
              setPicking({
                key: place,
                ids: marked.length > 0 ? [] : available.slice(0, manage?.max).map((row) => row.id),
              })
            }
            className="mr-auto h-11 text-[15px] font-medium"
          >
            {marked.length > 0 ? `Desmarcar ${marked.length}` : level === 'campaign' ? 'Marcar todas' : 'Marcar todos'}
          </button>
          <button
            type="button"
            disabled={marked.length === 0}
            onClick={() => manage?.onManage(toItems(marked))}
            className="h-11 rounded-full bg-primary px-6 text-[15px] font-semibold text-white disabled:opacity-40"
          >
            Alterar
          </button>
        </div>
      )}

      <Sheet open={adOpen} onOpenChange={setAdOpen}>
        <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto">
          {ad && <AdSheet key={ad.id} ad={ad} currency={accountOf(ad.accountId).currency} loadCreatives={loadCreatives} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function AdSheet({ ad, currency, loadCreatives }: { ad: AdRow; currency: string; loadCreatives: LoadCreatives }) {
  const [wanted] = useState(() => [{ accountId: ad.accountId, adId: ad.id }]);
  const creatives = useCreatives(loadCreatives, wanted, true);
  const result = mainResult(ad);
  const status = statusOf(ad, 'ad');
  return (
    <>
      <SheetHeader className="pb-0">
        <SheetTitle className="break-words">{ad.name}</SheetTitle>
        <p className="flex items-center gap-1.5 text-[14px] text-muted-foreground">
          <span aria-hidden className={cn('size-2 rounded-full', DOT[status.group])} />
          {status.label}
        </p>
      </SheetHeader>
      <div className={cn(styles.root, 'px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]')}>
        <div className="relative mx-auto aspect-[4/5] w-full max-w-[300px] rounded-[22px] bg-[#1c1820]">
          <Creative
            creative={creatives[ad.id]}
            name={ad.name}
            onRenew={async () => (await loadCreatives(ad.accountId, [ad.id], true))[0] ?? null}
          />
        </div>
        <p className="mt-5 text-[34px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
          {cash(ad.spend, currency)}
        </p>
        <p className="mt-2 text-[15px] text-muted-foreground tabular-nums">
          <b className="font-semibold text-foreground">{count(result.count)}</b>{' '}
          {result.count === 1 ? result.one : result.many}
          {result.cost !== null && (
            <>
              {' '}
              a <b className="font-semibold text-foreground">{cash(result.cost, currency, true)}</b> cada
            </>
          )}
        </p>
        <Figures row={ad} currency={currency} className="mt-5 border-t border-border pt-5" />
      </div>
    </>
  );
}
