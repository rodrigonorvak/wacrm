'use client';

import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  buildOverview,
  joinAds,
  KIND_LABEL,
  kindsOf,
  STEPS,
  type AccountOverview,
  type CampaignKind,
  type OverviewGroup,
} from '@/lib/ads-overview';
import { cn } from '@/lib/utils';
import { Thumb, useCreatives, type LoadCreatives } from './creative';
import { cash, count } from './format';
import { FunnelPanel } from './funnel-panel';
import { isStill } from './motion';
import { Podium } from './podium';
import { Segmented } from './segmented';
import { StatesMap } from './states-map';
import styles from './overview.module.css';

const PAGE = 8;

/** Funnel, states, podium and lists. Who uses it brings the numbers and the filters. */
export function AdsOverview({
  reports,
  currency,
  filters,
  loading = false,
  loadCreatives,
  companies,
}: {
  reports: AccountOverview[];
  currency: string;
  filters?: ReactNode;
  loading?: boolean;
  loadCreatives: LoadCreatives;
  /** With several companies on screen: lists them, and a tap chooses one. */
  companies?: { of: (accountId: string) => string; onChoose: (company: string) => void };
}) {
  const root = useRef<HTMLDivElement>(null);
  const [wanted, setWanted] = useState<CampaignKind | null>(null);
  const [campaign, setCampaign] = useState<string | null>(null);
  const ads = useMemo(() => joinAds(reports), [reports]);
  const kinds = useMemo(() => kindsOf(ads), [ads]);
  const kind = wanted && kinds.includes(wanted) ? wanted : kinds[0];
  const companyOf = companies?.of;
  const campaignId = campaign && ads.some((ad) => ad.campaignId === campaign && ad.kind === kind) ? campaign : null;
  const overview = useMemo(
    () => (kind ? buildOverview(reports, ads, kind, { campaignId, companyOf }) : null),
    [reports, ads, kind, campaignId, companyOf],
  );
  const withCompanies = companies !== undefined && (overview?.companies.length ?? 0) > 1;
  const chosen = overview?.campaigns.find((item) => item.id === campaignId);
  const toTop = () => root.current?.scrollIntoView({ behavior: isStill() ? 'auto' : 'smooth', block: 'start' });

  return (
    <div ref={root} className={cn(styles.root, 'scroll-mt-24')}>
      <div className="mb-4 flex flex-wrap items-center gap-2.5 empty:hidden">
        {filters}
        {kind && kinds.length > 1 && (
          <Segmented
            label="Tipo de campanha"
            value={kind}
            options={kinds.map((item) => ({ key: item, label: KIND_LABEL[item] }))}
            onChange={setWanted}
          />
        )}
        {chosen && (
          <Button variant="outline" className="h-11 max-w-full text-foreground" onClick={() => setCampaign(null)}>
            <span className="truncate">{chosen.name}</span>
            <X className="ml-1.5 size-4 shrink-0" aria-label="Tirar o filtro" />
          </Button>
        )}
      </div>
      {overview && kind ? (
        <div className={cn(styles.deck, 'transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
          <FunnelPanel kind={kind} overview={overview} currency={currency} />
          <StatesMap
            regions={overview.regions}
            currency={currency}
            withSales={kind !== 'sales' && overview.hasCrm}
            failed={reports.some((report) => report.regionsFailed)}
          />
          <Podium
            kind={kind}
            entries={overview.podium}
            currency={currency}
            companyOf={companyOf}
            loadCreatives={loadCreatives}
          />
          {withCompanies && (
            <GroupList
              key={`companies-${kind}`}
              title="Empresas"
              half
              kind={kind}
              groups={overview.companies}
              currency={currency}
              loadCreatives={loadCreatives}
              onChoose={(company) => {
                companies.onChoose(company);
                toTop();
              }}
            />
          )}
          <GroupList
            key={`campaigns-${kind}`}
            title="Campanhas"
            half={withCompanies}
            kind={kind}
            groups={overview.campaigns}
            currency={currency}
            loadCreatives={loadCreatives}
            chosen={campaignId}
            noteOf={companyOf ? (group) => companyOf(group.accountId) : undefined}
            onChoose={(id) => {
              setCampaign(id === campaignId ? null : id);
              toTop();
            }}
          />
        </div>
      ) : (
        <p className="dash-panel px-5 py-10 text-center text-sm text-muted-foreground">
          {loading ? 'Buscando os números na Meta…' : 'Nada gastou neste período. Escolha outro período.'}
        </p>
      )}
    </div>
  );
}

function GroupList({
  title,
  half = false,
  kind,
  groups,
  currency,
  loadCreatives,
  chosen,
  noteOf,
  onChoose,
}: {
  title: string;
  /** Shares the line with the other list on wide screens. */
  half?: boolean;
  kind: CampaignKind;
  groups: OverviewGroup[];
  currency: string;
  loadCreatives: LoadCreatives;
  chosen?: string | null;
  noteOf?: (group: OverviewGroup) => string;
  onChoose: (id: string) => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  const shown = groups.slice(0, limit);
  const creatives = useCreatives(loadCreatives, shown);
  const max = groups[0]?.spend ?? 1;
  const { results } = STEPS[kind];
  return (
    <section className={cn('dash-panel', styles.list, half && styles.half)}>
      <h2 className={styles.title}>{title}</h2>
      <ul>
        {shown.map((group) => (
          <li key={group.id}>
            <button
              type="button"
              className={cn(styles.row, 'tabular-nums')}
              aria-pressed={chosen === undefined ? undefined : chosen === group.id}
              onClick={() => onChoose(group.id)}
            >
              <Thumb creative={creatives[group.adId]} />
              <strong>{group.name}</strong>
              <span className={styles.money}>{cash(group.spend, currency)}</span>
              <small>
                {count(group.results)} {results[group.results === 1 ? 0 : 1]}
                {noteOf && <span className="block text-[13px]">{noteOf(group)}</span>}
              </small>
              <small>{group.results > 0 ? `${cash(group.spend / group.results, currency, true)} cada` : ''}</small>
              <span className={styles.share}>
                <b style={{ '--p': (group.spend / max) * 100 } as CSSProperties} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {groups.length > limit && (
        <div className="p-3 text-center">
          <Button variant="ghost" onClick={() => setLimit(limit + PAGE * 2)}>
            Mostrar mais ({groups.length - limit})
          </Button>
        </div>
      )}
    </section>
  );
}
