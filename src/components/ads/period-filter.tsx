'use client';

import { useState } from 'react';

import { AppSelect } from '@/components/ui/app-select';
import { DateField } from '@/components/ui/date-field';
import { ADS_PERIODS, rangeOf } from '@/lib/ads-period';

const PERIODS = [...ADS_PERIODS, ['custom', 'Escolher datas']] as const;

/** The chosen period and its dates, ready for `PeriodFilter`. */
export function usePeriod(initial: string) {
  const [period, setPeriod] = useState(initial);
  const [custom, setCustom] = useState(() => rangeOf('7'));
  return { period, setPeriod, custom, setCustom, range: period === 'custom' ? custom : rangeOf(period) };
}

export function PeriodFilter({ value, className }: { value: ReturnType<typeof usePeriod>; className?: string }) {
  const { period, setPeriod, custom, setCustom } = value;
  return (
    <>
      <div className={className}>
        <AppSelect aria-label="Período" value={period} onChange={setPeriod}>
          {PERIODS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </AppSelect>
      </div>
      {period === 'custom' && (
        <div className="flex items-center gap-2 max-sm:order-last max-sm:w-full">
          <DateField
            aria-label="Data inicial"
            value={custom.since}
            onChange={(since) => setCustom({ since, until: since > custom.until ? since : custom.until })}
            className="sm:w-40"
          />
          <DateField
            aria-label="Data final"
            value={custom.until}
            min={custom.since}
            onChange={(until) => setCustom({ ...custom, until })}
            className="sm:w-40"
          />
        </div>
      )}
    </>
  );
}
