'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { loadClientCreatives } from '@/components/ads/client-ads-overview';
import { MobileAds } from '@/components/ads/mobile-ads';
import { insideSelection, totalsByCurrency } from '@/lib/ads-table';
import { levelOf, openStep, selectionOf, type TrailStep } from '@/lib/ads-trail';
import type { AdLevel, AdRow } from '@/lib/meta-ads';

/** The company's own campaigns on the phone. `children` shows before opening anything. */
export function ClientMobileAds({
  since,
  until,
  refreshedAt,
  account,
  children,
}: {
  since: string;
  until: string;
  /** Changes when the person asks for new numbers; 0 before that. */
  refreshedAt: number;
  account: { name: string; currency: string };
  children?: ReactNode;
}) {
  const [outside, setOutside] = useState<AdLevel>('campaign');
  const [trail, setTrail] = useState<TrailStep[]>([]);
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState<Record<string, AdRow[]>>({});
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const asked = useRef(new Set<string>());
  const level = levelOf(trail, outside);
  const key = [level, since, until, refreshedAt].join('|');

  useEffect(() => {
    if (asked.current.has(key)) return;
    asked.current.add(key);
    void (async () => {
      const query = new URLSearchParams({ level, since, until, ...(refreshedAt ? { refresh: '1' } : {}) });
      const response = await fetch(`/api/integrations/meta-ads/rows?${query}`, { cache: 'no-store' }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (response?.ok && data) return setLoaded((current) => ({ ...current, [key]: data.rows }));
      asked.current.delete(key);
      setFailed({ key, message: data?.error ?? 'Não foi possível buscar os números na Meta.' });
    })();
  }, [key, level, since, until, refreshedAt]);

  const selection = selectionOf(trail);
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const rows = (loaded[key] ?? [])
    .filter((row) => row.spend > 0 && insideSelection(row, level, selection))
    .filter((row) => !query || row.name.toLocaleLowerCase('pt-BR').includes(query));
  const go = (next: TrailStep[]) => {
    setSearch('');
    setTrail(next);
    document.querySelector('.app-canvas')?.scrollTo({ top: 0 });
  };

  return (
    <>
      <MobileAds
        level={level}
        levels={['campaign', 'adset', 'ad']}
        trail={trail}
        rows={rows}
        totals={totalsByCurrency(rows, () => account.currency)}
        loading={!loaded[key] && failed?.key !== key}
        search={search}
        onSearch={setSearch}
        onLevel={(next) => {
          setSearch('');
          setOutside(next);
        }}
        onOpen={(row) => level !== 'ad' && go(openStep(trail, level, row))}
        onBack={() => go(trail.slice(0, -1))}
        accountOf={() => account}
        loadCreatives={loadClientCreatives}
        empty={
          <p className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
            {failed?.key === key
              ? failed.message
              : query
                ? 'Nada encontrado com esse nome.'
                : 'Nada gastou neste período. Escolha outro período.'}
          </p>
        }
      />
      {trail.length === 0 && children}
    </>
  );
}
