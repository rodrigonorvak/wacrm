'use client';

import { useId, useState, type CSSProperties } from 'react';

import { STATE_PATHS } from '@/components/ads/state-paths';
import { AppSelect } from '@/components/ui/app-select';
import type { Overview } from '@/lib/ads-overview';
import { stateName, UFS } from '@/lib/brazil-states';
import { cn } from '@/lib/utils';
import { cash, count, percent } from './format';
import styles from './overview.module.css';

type Metric = 'spend' | 'linkClicks' | 'ctr' | 'sales';

export function StatesMap({
  regions,
  currency,
  withSales,
  failed,
}: {
  regions: Overview['regions'];
  currency: string;
  withSales: boolean;
  failed: boolean;
}) {
  const key = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [picked, setPicked] = useState<Metric>('spend');
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const metric = picked === 'sales' && !withSales ? 'spend' : picked;

  const valueOf = (uf: string, name: Metric = metric) => {
    const region = regions[uf];
    if (!region) return 0;
    if (name === 'ctr') return region.impressions > 0 ? (region.linkClicks / region.impressions) * 100 : 0;
    return region[name];
  };
  const text = (value: number) =>
    metric === 'spend' ? cash(value, currency) : metric === 'ctr' ? percent(value) : count(value);

  const order = [...UFS].sort((a, b) => valueOf(b) - valueOf(a));
  const top = order.filter((uf) => valueOf(uf) > 0).slice(0, 5);
  const max = valueOf(order[0]);
  const positive = UFS.map((uf) => valueOf(uf)).filter((value) => value > 0);
  const min = metric === 'ctr' && positive.length > 1 ? Math.min(...positive) : 0;
  const fill = (uf: string) => {
    const value = valueOf(uf);
    if (value <= 0) return 'var(--none)';
    const strength = max > min ? ((value - min) / (max - min)) ** 0.6 : 1;
    return `color-mix(in oklab, var(--hi) ${Math.round(strength * 100)}%, var(--lo))`;
  };
  const active = hover ?? pinned;
  const spot = active ?? top[0];

  return (
    <section className={cn('dash-panel', styles.geo)}>
      <header>
        <h2 className={styles.title}>Por estado</h2>
        <div className="w-44">
          <AppSelect aria-label="Número do mapa" value={metric} onChange={(value) => setPicked(value as Metric)}>
            <option value="spend">Investido</option>
            <option value="linkClicks">Cliques</option>
            <option value="ctr">CTR</option>
            {withSales && <option value="sales">Vendas pelo DDD</option>}
          </AppSelect>
        </div>
      </header>
      <svg
        className={styles.land}
        viewBox="0 0 500 530"
        role="img"
        aria-label="Mapa do Brasil por estado. A lista abaixo traz os maiores."
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          {UFS.map((uf) => (
            <path key={uf} id={`${key}${uf}`} d={STATE_PATHS[uf]} />
          ))}
        </defs>
        {[9, 4.5].map((depth) => (
          <g key={depth} className={styles.depth} transform={`translate(0 ${depth})`}>
            {UFS.map((uf) => (
              <path key={uf} d={STATE_PATHS[uf]} />
            ))}
          </g>
        ))}
        <g className={styles.states}>
          {UFS.map((uf) => (
            <path
              key={uf}
              d={STATE_PATHS[uf]}
              style={{ fill: fill(uf), '--r': order.indexOf(uf) } as CSSProperties}
              onPointerEnter={(event) => event.pointerType === 'mouse' && setHover(uf)}
              onClick={() => setPinned(pinned === uf ? null : uf)}
            />
          ))}
        </g>
        {active && <use key={active} href={`#${key}${active}`} className={styles.lifted} style={{ fill: fill(active) }} />}
      </svg>
      {spot ? (
        <p className={cn(styles.spot, 'tabular-nums')} aria-live="polite">
          <b>{stateName(spot)}</b>
          {regions[spot] ? (
            <>
              <span>{cash(valueOf(spot, 'spend'), currency)} investidos</span>
              <span>{count(valueOf(spot, 'linkClicks'))} cliques</span>
              <span>CTR {percent(valueOf(spot, 'ctr'))}</span>
              {withSales && (
                <span>
                  {count(valueOf(spot, 'sales'))} {valueOf(spot, 'sales') === 1 ? 'venda' : 'vendas'}
                </span>
              )}
            </>
          ) : (
            <span>Sem entrega neste período</span>
          )}
        </p>
      ) : (
        <p className={styles.spot}>
          {failed ? 'O Meta não devolveu a divisão por estado agora.' : 'Nenhum estado com número neste período.'}
        </p>
      )}
      <ol className={styles.rank}>
        {top.map((uf) => (
          <li key={uf}>
            <button
              type="button"
              aria-pressed={pinned === uf}
              style={{ '--p': (valueOf(uf) / max) * 100 } as CSSProperties}
              onClick={() => setPinned(pinned === uf ? null : uf)}
            >
              <span>{stateName(uf)}</span>
              <strong className="tabular-nums">{text(valueOf(uf))}</strong>
            </button>
          </li>
        ))}
      </ol>
      {metric === 'sales' && <p className={styles.note}>Estado estimado pelo DDD do cliente no CRM.</p>}
    </section>
  );
}
