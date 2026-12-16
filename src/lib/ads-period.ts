import { localDayKey } from '@/lib/dashboard/date-utils';

export const ADS_PERIODS = [
  ['today', 'Hoje'],
  ['yesterday', 'Ontem'],
  ['7', 'Últimos 7 dias'],
  ['30', 'Últimos 30 dias'],
  ['month', 'Este mês'],
  ['last-month', 'Mês passado'],
] as const;

export function rangeOf(period: string) {
  const now = new Date();
  const [year, month, date] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const day = (m: number, d: number) => localDayKey(new Date(year, m, d));
  if (period === 'yesterday') return { since: day(month, date - 1), until: day(month, date - 1) };
  if (period === 'month') return { since: day(month, 1), until: day(month, date) };
  if (period === 'last-month') return { since: day(month - 1, 1), until: day(month, 0) };
  return { since: day(month, date + 1 - (Number(period) || 1)), until: day(month, date) };
}
