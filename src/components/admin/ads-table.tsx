'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  costPerConversation,
  costPerLead,
  cpm,
  ctr,
  roas,
  statusOf,
  type AdNumbers,
  type AdTotals,
} from '@/lib/ads-table';
import type { AdLevel, AdRow } from '@/lib/meta-ads';
import { cn } from '@/lib/utils';

const number = new Intl.NumberFormat('pt-BR');
const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formats = new Map<string, Intl.NumberFormat>();

export function money(value: number, currency: string) {
  let format = formats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat('pt-BR', { style: 'currency', currency });
    formats.set(currency, format);
  }
  return format.format(value);
}

const DASH = '—';
const orDash = (value: number | null, text: (value: number) => string) => (value === null ? DASH : text(value));

interface Column {
  key: string;
  label: string;
  value: (row: AdNumbers) => number | null;
  text: (value: number, currency: string) => string;
}

const count = (value: number) => number.format(value);
const COLUMNS: Column[] = [
  { key: 'impressions', label: 'Impressões', value: (r) => r.impressions, text: count },
  { key: 'linkClicks', label: 'Cliques no link', value: (r) => r.linkClicks, text: count },
  { key: 'ctr', label: 'CTR', value: ctr, text: (value) => `${decimal.format(value)}%` },
  { key: 'cpm', label: 'CPM', value: cpm, text: money },
  { key: 'conversations', label: 'Conversas', value: (r) => r.conversations, text: count },
  { key: 'leads', label: 'Leads', value: (r) => r.leads, text: count },
  { key: 'cpl', label: 'Custo por lead', value: costPerLead, text: money },
  { key: 'purchases', label: 'Compras', value: (r) => r.purchases, text: count },
  { key: 'purchaseValue', label: 'Faturamento', value: (r) => r.purchaseValue, text: money },
  { key: 'roas', label: 'ROAS', value: roas, text: (value) => decimal.format(value) },
];
const show = (column: Column, row: AdNumbers, currency: string) =>
  orDash(column.value(row), (value) => column.text(value, currency));

const LEVEL_NAME: Record<AdLevel, [string, string]> = {
  account: ['conta', 'contas'],
  campaign: ['campanha', 'campanhas'],
  adset: ['conjunto', 'conjuntos'],
  ad: ['anúncio', 'anúncios'],
};
export const countOf = (total: number, level: AdLevel) => `${count(total)} ${LEVEL_NAME[level][total === 1 ? 0 : 1]}`;

const DOT = {
  active: 'bg-emerald-500',
  paused: 'bg-muted-foreground/40',
  issue: 'bg-amber-500',
  other: 'bg-muted-foreground/40',
};

function Status({ row, level }: { row: AdRow; level: AdLevel }) {
  const status = statusOf(row, level);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[status.group])} />
      {status.label}
    </span>
  );
}

function budgetText(row: AdRow, level: AdLevel, currency: string) {
  if (row.budget) return `${money(row.budget.value, currency)} ${row.budget.kind === 'daily' ? 'por dia' : 'no total'}`;
  // Nothing was read about it, so there is nothing to say.
  if (!row.status) return DASH;
  return level === 'campaign' ? 'Nos conjuntos' : 'Na campanha';
}

const PAGE = 100;

export function AdsTable({
  rows,
  totals,
  level,
  accountOf,
  selected,
  onSelect,
}: {
  rows: AdRow[];
  totals: AdTotals[];
  level: AdLevel;
  accountOf: (id: string) => { name: string; company: string; currency: string };
  selected: string[];
  /** Missing on ads, the last level. */
  onSelect?: (ids: string[]) => void;
}) {
  const [sort, setSort] = useState<{ key: string; up: boolean }>({ key: 'spend', up: false });
  const [limit, setLimit] = useState(PAGE);

  const marked = new Set(selected);
  const sortColumn = COLUMNS.find((column) => column.key === sort.key);
  const sortValue = (row: AdRow) =>
    sortColumn ? (sortColumn.value(row) ?? -1) : sort.key === 'reach' ? row.reach : row.spend;
  const sorted = [...rows].sort(
    (a, b) =>
      (sort.key === 'name' ? a.name.localeCompare(b.name, 'pt-BR') : sortValue(a) - sortValue(b)) * (sort.up ? 1 : -1),
  );
  const shown = sorted.slice(0, limit);
  const hasBudget = level === 'campaign' || level === 'adset';

  const toggle = (id: string) =>
    onSelect?.(marked.has(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  const allMarked = rows.length > 0 && rows.every((row) => marked.has(row.id));

  const ariaSort = (key: string) => (sort.key === key ? (sort.up ? 'ascending' : 'descending') : undefined);
  const sortButton = (key: string, label: string) => (
    <button
      type="button"
      className="inline-flex items-center gap-1 hover:text-foreground"
      onClick={() => setSort({ key, up: sort.key === key ? !sort.up : key === 'name' })}
    >
      {label}
      {sort.key === key && (sort.up ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  );
  const head = (key: string, label: string) => (
    <th
      key={key}
      scope="col"
      aria-sort={ariaSort(key)}
      className="px-3 py-3 text-right font-medium whitespace-nowrap"
    >
      {sortButton(key, label)}
    </th>
  );
  const cell = 'px-3 py-3 text-right whitespace-nowrap tabular-nums';

  return (
    <section className="dash-panel overflow-hidden">
      <div className="overflow-x-auto max-lg:hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th
                scope="col"
                aria-sort={ariaSort('name')}
                className="sticky left-0 z-10 bg-card [html[data-visual=glass]_&]:bg-[#1f1b33] py-3 pr-3 pl-4 text-left font-medium"
              >
                <span className="flex items-center gap-3">
                  {onSelect && (
                    <Checkbox
                      aria-label="Marcar tudo"
                      checked={allMarked}
                      indeterminate={!allMarked && rows.some((row) => marked.has(row.id))}
                      onCheckedChange={() => onSelect(allMarked ? [] : rows.map((row) => row.id))}
                    />
                  )}
                  {sortButton('name', 'Nome')}
                </span>
              </th>
              <th scope="col" className="px-3 py-3 text-left font-medium">
                Status
              </th>
              <th scope="col" className="px-3 py-3 text-left font-medium">
                {level === 'account' ? 'Empresa' : 'Conta'}
              </th>
              {hasBudget && (
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Orçamento
                </th>
              )}
              {head('spend', 'Gasto')}
              {head('reach', 'Alcance')}
              {COLUMNS.map((column) => head(column.key, column.label))}
            </tr>
          </thead>
          <tbody>
            {totals.map((total) => (
              <tr key={total.currency} className="border-b border-border bg-muted font-semibold text-foreground">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-muted [html[data-visual=glass]_&]:bg-[#37334a] py-3 pr-3 pl-4 text-left font-semibold whitespace-nowrap"
                >
                  {countOf(total.count, level)}
                  {totals.length > 1 && ` em ${total.currency}`}
                </th>
                <td colSpan={hasBudget ? 3 : 2} />
                <td className={cell}>{money(total.spend, total.currency)}</td>
                <td
                  className={cn(cell, 'font-normal text-muted-foreground')}
                  title="Alcance não se soma: a mesma pessoa pode estar em várias linhas."
                >
                  {DASH}
                </td>
                {COLUMNS.map((column) => (
                  <td key={column.key} className={cell}>
                    {show(column, total, total.currency)}
                  </td>
                ))}
              </tr>
            ))}
            {shown.map((row, index) => {
              const account = accountOf(row.accountId);
              return (
                <tr
                  key={row.id}
                  className={cn(
                    'border-b border-border text-foreground last:border-0',
                    // Opaque: the name column stays put and covers the others.
                    index % 2 === 0
                      ? 'bg-card [html[data-visual=glass]_&]:bg-[#1f1b33]'
                      : 'bg-[#f1f4f8] [html[data-visual=glass]_&]:bg-[#2b2640]',
                  )}
                >
                  <th scope="row" className="sticky left-0 z-10 bg-inherit py-3 pr-3 pl-4 text-left font-medium">
                    <span className="flex items-center gap-3">
                      {onSelect && (
                        <Checkbox
                          aria-label={`Marcar ${row.name}`}
                          checked={marked.has(row.id)}
                          onCheckedChange={() => toggle(row.id)}
                        />
                      )}
                      <span className="line-clamp-2 w-56 break-words" title={row.name}>
                        {row.name}
                      </span>
                    </span>
                  </th>
                  <td className="px-3 py-3">
                    <Status row={row} level={level} />
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">
                    <span className="block max-w-40 truncate">
                      {level === 'account' ? account.company : account.name}
                    </span>
                  </td>
                  {hasBudget && <td className={cell}>{budgetText(row, level, account.currency)}</td>}
                  <td className={cn(cell, 'font-semibold')}>{money(row.spend, account.currency)}</td>
                  <td className={cell}>{count(row.reach)}</td>
                  {COLUMNS.map((column) => (
                    <td key={column.key} className={cell}>
                      {show(column, row, account.currency)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-border lg:hidden">
        {shown.map((row) => {
          const account = accountOf(row.accountId);
          const { currency } = account;
          const each = (cost: number | null) => (cost === null ? null : `${money(cost, currency)} cada`);
          return (
            <li key={row.id} className="p-4 even:bg-muted/60">
              <div className="flex items-start gap-3">
                {onSelect && (
                  <Checkbox
                    className="relative mt-0.5 size-5 after:absolute after:-inset-3"
                    aria-label={`Marcar ${row.name}`}
                    checked={marked.has(row.id)}
                    onCheckedChange={() => toggle(row.id)}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words text-foreground">{row.name}</p>
                  <p className="mt-0.5 flex min-w-0 items-center gap-2">
                    <Status row={row} level={level} />
                    <span className="truncate text-xs text-muted-foreground">
                      {level === 'account' ? account.company : account.name}
                    </span>
                  </p>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-3">
                <Figure label="Gasto" value={money(row.spend, currency)} />
                <Figure label="Conversas" value={count(row.conversations)} note={each(costPerConversation(row))} />
                <Figure label="Leads" value={count(row.leads)} note={each(costPerLead(row))} />
              </dl>
              <details className="group mt-2">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-sm text-muted-foreground [&::-webkit-details-marker]:hidden">
                  Mais números
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                </summary>
                <dl className="mt-1 grid grid-cols-2 gap-3">
                  {hasBudget && <Figure label="Orçamento" value={budgetText(row, level, currency)} />}
                  <Figure label="Alcance" value={count(row.reach)} />
                  {COLUMNS.filter((column) => !['conversations', 'leads', 'cpl'].includes(column.key)).map((column) => (
                    <Figure key={column.key} label={column.label} value={show(column, row, currency)} />
                  ))}
                </dl>
              </details>
            </li>
          );
        })}
      </ul>

      {sorted.length > limit && (
        <div className="border-t border-border p-3 text-center">
          <Button variant="ghost" onClick={() => setLimit((value) => value + PAGE)}>
            Mostrar mais ({count(sorted.length - limit)})
          </Button>
        </div>
      )}
    </section>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums text-foreground">
        {value}
        {note && <span className="block text-xs font-normal text-muted-foreground">{note}</span>}
      </dd>
    </div>
  );
}
