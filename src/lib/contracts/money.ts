/** Reads what people type in Brazil: "1.600", "1.600,50", "1600", "1600.5". */
export function parseMoney(raw: string): number {
  const clean = raw.replace(/[^\d,.]/g, '');
  if (!clean) return NaN;
  const normalized = clean.includes(',')
    ? clean.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(clean)
      ? clean.replace(/\./g, '')
      : clean;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export function moneyInput(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value)
    ? ''
    : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Today in Brazil (YYYY-MM-DD), whatever the server or browser time zone. */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
