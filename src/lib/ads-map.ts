import type { StatusGroup } from '@/lib/ads-table';
import type { PlatformAdAccount } from '@/lib/platform-ads';

export interface MapAccount extends PlatformAdAccount {
  /** Null while Meta has not answered, or when it refused this account. */
  spend: number | null;
  group: StatusGroup;
}

const MIN = 76;
const MAX = 128;

/** The area grows with the spend, compared only inside the same currency. */
export function sphereSize(spend: number | null, top: number, zoom: number): number {
  const share = spend && top > 0 ? Math.sqrt(Math.min(spend / top, 1)) : 0;
  return Math.round((MIN + (MAX - MIN) * share) * zoom);
}

export function topSpend(accounts: MapAccount[]): Map<string, number> {
  const top = new Map<string, number>();
  for (const { currency, spend } of accounts) top.set(currency, Math.max(top.get(currency) ?? 0, spend ?? 0));
  return top;
}

export function spendByCurrency(accounts: MapAccount[]): { currency: string; spend: number }[] {
  const sums = new Map<string, number>();
  for (const { currency, spend } of accounts) sums.set(currency, (sums.get(currency) ?? 0) + (spend ?? 0));
  return [...sums].map(([currency, spend]) => ({ currency, spend })).sort((a, b) => b.spend - a.spend);
}

export interface Cluster {
  title: string | null;
  accounts: MapAccount[];
}

const GROUP_FROM = 9;

/** A crowded area is split by company; companies with one account go together at the end. */
export function clusters(accounts: MapAccount[]): Cluster[] {
  const sorted = [...accounts].sort(
    (a, b) => (b.spend ?? 0) - (a.spend ?? 0) || a.name.localeCompare(b.name, 'pt-BR'),
  );
  if (sorted.length < GROUP_FROM) return [{ title: null, accounts: sorted }];
  const byCompany = new Map<string, MapAccount[]>();
  for (const account of sorted) byCompany.set(account.company, [...(byCompany.get(account.company) ?? []), account]);
  const big = [...byCompany].filter(([, list]) => list.length > 1);
  if (big.length === 0 || byCompany.size === 1) return [{ title: null, accounts: sorted }];
  const single = [...byCompany].filter(([, list]) => list.length === 1).flatMap(([, list]) => list);
  const groups: Cluster[] = big.map(([title, list]) => ({ title, accounts: list }));
  if (single.length > 0) groups.push({ title: 'Outras empresas', accounts: single });
  return groups;
}
