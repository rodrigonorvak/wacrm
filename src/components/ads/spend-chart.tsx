'use client';

import { useState } from 'react';

const label = (day: string, long = false) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(
    'pt-BR',
    long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: '2-digit', month: '2-digit' },
  );

function niceCeil(max: number) {
  const pow = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 5, 10].find((step) => max <= step * pow) ?? 10) * pow;
}

/** Daily spend, one bar per day. */
export function SpendChart({
  data,
  money,
}: {
  data: { day: string; spend: number }[];
  money: (value: number, whole?: boolean) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((point) => point.spend));
  if (max === 0) {
    return <p className="py-14 text-center text-sm text-muted-foreground">Nenhum gasto neste período.</p>;
  }
  const top = niceCeil(max);
  const stride = Math.max(1, Math.ceil(data.length / 6));
  const current = active === null ? null : data[active];
  const at = active === null ? 0 : ((active + 0.5) / data.length) * 100;

  return (
    <figure className="flex gap-3" aria-label="Investimento por dia">
      <div
        className="flex h-44 flex-col justify-between text-right text-[11px] tabular-nums text-muted-foreground"
        aria-hidden
      >
        <span className="-translate-y-1/2">{money(top, true)}</span>
        <span>{money(top / 2, true)}</span>
        <span className="translate-y-1/2">0</span>
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="absolute inset-x-0 top-0 h-44" aria-hidden>
          <div className="absolute inset-x-0 top-0 border-t border-border" />
          <div className="absolute inset-x-0 top-1/2 border-t border-border" />
          <div className="absolute inset-x-0 bottom-0 border-t border-border" />
        </div>
        <div className="relative flex h-44 items-end" onPointerLeave={() => setActive(null)}>
          {data.map((point, index) => (
            <div
              key={point.day}
              role="img"
              aria-label={`${label(point.day, true)}: ${money(point.spend)}`}
              className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
              onPointerEnter={() => setActive(index)}
              onPointerDown={() => setActive(index)}
            >
              <div
                className="w-full max-w-6 rounded-t bg-primary transition-opacity"
                style={{
                  height: `${(point.spend / top) * 100}%`,
                  opacity: active === null || active === index ? 1 : 0.4,
                }}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex text-[11px] tabular-nums text-muted-foreground" aria-hidden>
          {data.map((point, index) => (
            <span key={point.day} className="relative h-4 min-w-0 flex-1">
              {index % stride === 0 && (
                <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{label(point.day)}</span>
              )}
            </span>
          ))}
        </div>
        {current && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg"
            style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}
          >
            <span className="font-semibold tabular-nums text-popover-foreground">{money(current.spend)}</span>
            <span className="ml-2 text-muted-foreground">{label(current.day, true)}</span>
          </div>
        )}
      </div>
    </figure>
  );
}
