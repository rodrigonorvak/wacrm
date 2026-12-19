'use client';

import { useLayoutEffect, useRef } from 'react';

import { STEPS, type CampaignKind, type PodiumEntry } from '@/lib/ads-overview';
import { cn } from '@/lib/utils';
import { Creative, useCreatives, type LoadCreatives } from './creative';
import { cash, count, percent } from './format';
import { isStill, useSeen } from './motion';
import styles from './overview.module.css';

const PLACES = [styles.first, styles.second, styles.third];

export function Podium({
  kind,
  entries,
  currency,
  companyOf,
  loadCreatives,
}: {
  kind: CampaignKind;
  entries: PodiumEntry[];
  currency: string;
  companyOf?: (accountId: string) => string;
  loadCreatives: LoadCreatives;
}) {
  const [root, seen] = useSeen<HTMLElement>();
  const creatives = useCreatives(loadCreatives, entries, true);
  const cards = useRef(new Map<string, DOMRect>());
  const { results } = STEPS[kind];
  const withSales = entries.some((entry) => entry.sales > 0);
  const order = entries.map((entry) => entry.adId).join();

  // Who changes place walks to the new step instead of jumping.
  useLayoutEffect(() => {
    const stage = root.current!;
    const now = new Map<string, DOMRect>();
    const origin = stage.getBoundingClientRect();
    for (const card of stage.querySelectorAll<HTMLElement>('[data-ad]')) {
      const box = card.getBoundingClientRect();
      const place = new DOMRect(box.x - origin.x, box.y - origin.y, box.width, box.height);
      const id = card.dataset.ad!;
      now.set(id, place);
      if (cards.current.size === 0 || isStill()) continue;
      const old = cards.current.get(id);
      if (old && Math.abs(old.x - place.x) < 2 && Math.abs(old.width - place.width) < 2) continue;
      card.animate(
        old
          ? [
              {
                transformOrigin: '0 0',
                transform: `translate(${old.x - place.x}px, ${old.y - place.y}px) scale(${old.width / place.width})`,
              },
              { transformOrigin: '0 0', transform: 'none' },
            ]
          : [
              { opacity: 0, transform: 'translateY(40px)' },
              { opacity: 1, transform: 'none' },
            ],
        { duration: 650, easing: 'cubic-bezier(.22,1,.36,1)' },
      );
    }
    cards.current = now;
  }, [order, root]);

  return (
    <section ref={root} className={cn(styles.show, seen ? styles.seen : styles.unseen)}>
      <span aria-hidden className={cn(styles.beam, styles.left)} />
      <span aria-hidden className={styles.beam} />
      <span aria-hidden className={cn(styles.beam, styles.right)} />
      <header>
        <h2 className={styles.title}>Melhores criativos</h2>
        <p>{withSales ? `Nota: ${results[1]}, vendas e CTR` : `Nota: ${results[1]} e CTR`}</p>
      </header>
      <div className={styles.pod}>
        {[1, 0, 2].map((place) => {
          const entry = entries[place];
          return (
            <div key={place} className={cn(styles.slot, PLACES[place])}>
              {entry ? (
                <div key={entry.adId} className={styles.card} data-ad={entry.adId}>
                  <Creative
                    creative={creatives[entry.adId]}
                    name={entry.name}
                    onRenew={async () => (await loadCreatives(entry.accountId, [entry.adId], true))[0] ?? null}
                  />
                </div>
              ) : (
                <p className={styles.vacant}>Vaga aberta</p>
              )}
              <div className={styles.step}>
                <div className={styles.face} aria-hidden>
                  {place + 1}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {entries.length > 0 ? (
        <ol className={styles.who}>
          {entries.map((entry, index) => (
            <li key={entry.adId}>
              <span className={styles.place}>{index + 1}</span>
              <h3>{entry.name}</h3>
              <span className={styles.score}>
                {count(entry.score)} <small>pontos</small>
              </span>
              <p>
                {companyOf && <span className="block">{companyOf(entry.accountId)}</span>}
                <b>{count(entry.results)}</b> {results[entry.results === 1 ? 0 : 1]} a{' '}
                <b>{cash(entry.cost, currency, true)}</b>
                {withSales && (
                  <>
                    , <b>{count(entry.sales)}</b> {entry.sales === 1 ? 'venda' : 'vendas'}
                  </>
                )}
                , CTR <b>{percent(entry.ctr)}</b>
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="relative border-t border-[var(--line)] bg-[var(--who)] px-5 py-5 text-sm text-muted-foreground">
          Para subir no pódio, o criativo precisa de 500 impressões e pelo menos 1 {results[0]} no período.
        </p>
      )}
    </section>
  );
}
