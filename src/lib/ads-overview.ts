import type { AdMetrics } from '@/lib/meta-ads'

/** A sale on the site and a chat on WhatsApp are different paths. */
export type CampaignKind = 'sales' | 'messages' | 'form'

export const KIND_LABEL: Record<CampaignKind, string> = {
  sales: 'Vendas',
  messages: 'Mensagens',
  form: 'Formulário',
}

export interface OverviewAd extends AdMetrics {
  id: string
  name: string
  campaignId: string
  campaignName: string
  objective: string
}

export interface OverviewRegion {
  /** Null outside Brazil or when Meta does not know. */
  uf: string | null
  campaignId: string
  spend: number
  impressions: number
  linkClicks: number
}

/** How far a lead of an ad went in the CRM. */
export interface CrmDeal {
  adId: string
  step: 'lead' | 'qualified' | 'scheduled' | 'sale'
  value: number
  uf: string | null
}

export interface AccountOverview {
  id: string
  ads: OverviewAd[]
  regions: OverviewRegion[]
  /** Null when no CRM is behind this ad account. */
  crm: CrmDeal[] | null
  regionsFailed?: boolean
  error?: string
  reconnect?: boolean
  updatedAt: number
}

export interface AdCreative {
  adId: string
  kind: 'image' | 'video' | 'carousel'
  image: string | null
  cards: number
  /** Direct file, when Meta releases it. */
  video: string | null
  /** Meta's own preview of the ad: plays when the file is not released. */
  preview: string | null
  seconds: number | null
}

export const emptyOverview = (id: string): AccountOverview => ({ id, ads: [], regions: [], crm: null, updatedAt: 0 })

/** Map.groupBy, which older iPhones do not have. */
function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

type Results = Pick<AdMetrics, 'conversations' | 'leads' | 'purchases' | 'carts' | 'checkouts'>

/**
 * What the campaign is for, by what it brought. Purchases alone do not make a
 * site campaign: the CRM sends the sales of chat campaigns back to Meta.
 */
export function kindOf(results: Results, objective = ''): CampaignKind {
  const site = results.carts + results.checkouts
  if (results.conversations > 0 && site === 0) return 'messages'
  if (results.leads > 0 && site === 0 && results.purchases === 0) return 'form'
  if (site > 0 || results.purchases > 0) return 'sales'
  if (/MESSAGES|ENGAGEMENT/.test(objective)) return 'messages'
  if (/LEAD/.test(objective)) return 'form'
  return 'sales'
}

export interface Step {
  label: string
  /** "por clique", "por conversa". */
  unit: string
}

export const STEPS: Record<CampaignKind, { steps: Step[]; standard: number[]; result: number; results: [string, string] }> = {
  sales: {
    steps: [
      { label: 'Impressões', unit: 'mil' },
      { label: 'Cliques', unit: 'clique' },
      { label: 'Page view', unit: 'page view' },
      { label: 'Carrinho', unit: 'carrinho' },
      { label: 'IC', unit: 'IC' },
      { label: 'Compras', unit: 'compra' },
    ],
    standard: [0, 1, 2, 4, 5],
    result: 5,
    results: ['compra', 'compras'],
  },
  messages: {
    steps: [
      { label: 'Impressões', unit: 'mil' },
      { label: 'Cliques', unit: 'clique' },
      { label: 'Conversas', unit: 'conversa' },
      { label: 'Qualificados', unit: 'qualificado' },
      { label: 'Agendados', unit: 'agendamento' },
      { label: 'Vendas', unit: 'venda' },
    ],
    standard: [0, 1, 2, 3, 5],
    result: 2,
    results: ['conversa', 'conversas'],
  },
  form: {
    steps: [
      { label: 'Impressões', unit: 'mil' },
      { label: 'Cliques', unit: 'clique' },
      { label: 'Leads', unit: 'lead' },
      { label: 'Qualificados', unit: 'qualificado' },
      { label: 'Agendados', unit: 'agendamento' },
      { label: 'Vendas', unit: 'venda' },
    ],
    standard: [0, 1, 2, 3, 5],
    result: 2,
    results: ['lead', 'leads'],
  },
}

/** Without a CRM behind it, a chat or form funnel ends in the result. */
export const stepsAvailable = (kind: CampaignKind, hasCrm: boolean) =>
  STEPS[kind].steps.map((_, index) => index).filter((index) => kind === 'sales' || hasCrm || index < 3)

type Deals = Pick<CrmDeal, 'step' | 'value'>[]
const REACHED = { lead: 0, qualified: 1, scheduled: 2, sale: 3 }
const reached = (deals: Deals, step: CrmDeal['step']) => deals.filter((deal) => REACHED[deal.step] >= REACHED[step]).length

/** The six numbers of the funnel, in order. */
export function funnelOf(kind: CampaignKind, row: Omit<AdMetrics, 'reach'>, deals: Deals): number[] {
  if (kind === 'sales') {
    return [row.impressions, row.linkClicks, row.pageViews, row.carts, row.checkouts, row.purchases]
  }
  return [
    row.impressions,
    row.linkClicks,
    kind === 'messages' ? row.conversations : row.leads,
    reached(deals, 'qualified'),
    reached(deals, 'scheduled'),
    reached(deals, 'sale'),
  ]
}

const FIELDS = [
  'spend',
  'impressions',
  'linkClicks',
  'pageViews',
  'carts',
  'checkouts',
  'conversations',
  'leads',
  'purchases',
  'purchaseValue',
] as const
export type SummedMetrics = Record<(typeof FIELDS)[number], number>

export function sumMetrics(rows: SummedMetrics[]): SummedMetrics {
  const total = Object.fromEntries(FIELDS.map((field) => [field, 0])) as SummedMetrics
  for (const row of rows) for (const field of FIELDS) total[field] += row[field]
  return total
}

const ratio = (value: number, by: number) => (by > 0 ? value / by : 0)

export interface PodiumEntry {
  accountId: string
  /** The copy of the creative that spent the most. */
  adId: string
  name: string
  results: number
  sales: number
  ctr: number
  cost: number
  score: number
}

/** "Anúncio – Cópia 2" is the same creative as "Anúncio". */
const creativeName = (name: string) =>
  name
    .replace(/(?:\s*[-–—]\s*(?:c[óo]pia|copy)(?:\s*\d+)?)+\s*$/i, '')
    .trim()
    .toLocaleLowerCase('pt-BR')

export interface OverviewGroup {
  id: string
  name: string
  spend: number
  results: number
  /** Ad shown as its picture. */
  accountId: string
  adId: string
}

export interface Overview {
  spend: number
  funnel: number[]
  results: number
  revenue: number
  hasCrm: boolean
  podium: PodiumEntry[]
  campaigns: OverviewGroup[]
  companies: OverviewGroup[]
  regions: Record<string, { spend: number; linkClicks: number; impressions: number; sales: number }>
}

export interface AdOfAccount extends OverviewAd {
  accountId: string
  kind: CampaignKind
  deals: CrmDeal[]
}

/** Every ad with the kind of its campaign and what the CRM knows of it. */
export function joinAds(reports: AccountOverview[]): AdOfAccount[] {
  return reports.flatMap((report) => {
    const campaigns = groupBy(report.ads, (ad) => ad.campaignId)
    const deals = groupBy(report.crm ?? [], (deal) => deal.adId)
    return report.ads.map((ad) => ({
      ...ad,
      accountId: report.id,
      kind: kindOf(sumMetrics(campaigns.get(ad.campaignId)!), ad.objective),
      deals: deals.get(ad.id) ?? [],
    }))
  })
}

/** Kinds with spend, the biggest first. */
export function kindsOf(ads: AdOfAccount[]): CampaignKind[] {
  const spend = new Map<CampaignKind, number>()
  for (const ad of ads) spend.set(ad.kind, (spend.get(ad.kind) ?? 0) + ad.spend)
  return [...spend].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]).map(([kind]) => kind)
}

const salesOf = (ads: AdOfAccount[]) => reached(ads.flatMap((ad) => ad.deals), 'sale')

function podiumOf(kind: CampaignKind, ads: AdOfAccount[]): PodiumEntry[] {
  const entries = [...groupBy(ads, (ad) => `${ad.accountId}|${creativeName(ad.name) || ad.id}`).values()]
    .map((copies) => {
      const total = sumMetrics(copies)
      const main = copies.reduce((best, ad) => (ad.spend > best.spend ? ad : best))
      const results = funnelOf(kind, total, [])[STEPS[kind].result]
      return {
        accountId: main.accountId,
        adId: main.id,
        name: main.name,
        results,
        sales: kind === 'sales' ? 0 : salesOf(copies),
        ctr: ratio(total.linkClicks * 100, total.impressions),
        cost: ratio(total.spend, results),
        impressions: total.impressions,
      }
    })
    // Ten impressions and one click is not a winner.
    .filter((entry) => entry.impressions >= 500 && entry.results >= 1)
  const top = (field: 'results' | 'sales' | 'ctr') => Math.max(0, ...entries.map((entry) => entry[field]))
  const [results, sales, ctr] = [top('results'), top('sales'), top('ctr')]
  const weight = sales > 0 ? { results: 40, sales: 40, ctr: 20 } : { results: 70, sales: 0, ctr: 30 }
  return entries
    .map((entry) => ({
      accountId: entry.accountId,
      adId: entry.adId,
      name: entry.name,
      results: entry.results,
      sales: entry.sales,
      ctr: entry.ctr,
      cost: entry.cost,
      score:
        ratio(entry.results, results) * weight.results +
        ratio(entry.sales, sales) * weight.sales +
        ratio(entry.ctr, ctr) * weight.ctr,
    }))
    .sort((a, b) => b.score - a.score || a.cost - b.cost)
    .slice(0, 3)
}

function groupsOf(kind: CampaignKind, ads: AdOfAccount[], keyOf: (ad: AdOfAccount) => [string, string]): OverviewGroup[] {
  return [...groupBy(ads, (ad) => keyOf(ad)[0])]
    .map(([id, members]) => {
      const total = sumMetrics(members)
      const main = members.reduce((best, ad) => (ad.spend > best.spend ? ad : best))
      return {
        id,
        name: keyOf(main)[1],
        spend: total.spend,
        results: funnelOf(kind, total, [])[STEPS[kind].result],
        accountId: main.accountId,
        adId: main.id,
      }
    })
    .filter((group) => group.spend > 0)
    .sort((a, b) => b.spend - a.spend)
}

/** Everything the screen draws, for one kind of campaign. */
export function buildOverview(
  reports: AccountOverview[],
  all: AdOfAccount[],
  kind: CampaignKind,
  options: { campaignId?: string | null; companyOf?: (accountId: string) => string } = {},
): Overview {
  const ofKind = all.filter((ad) => ad.kind === kind)
  const ads = options.campaignId ? ofKind.filter((ad) => ad.campaignId === options.campaignId) : ofKind
  const total = sumMetrics(ads)
  const deals = ads.flatMap((ad) => ad.deals)
  const funnel = funnelOf(kind, total, deals)
  const inside = new Set(ads.map((ad) => ad.campaignId))
  const accounts = new Set(ads.map((ad) => ad.accountId))

  const regions: Overview['regions'] = {}
  const regionOf = (uf: string) => (regions[uf] ??= { spend: 0, linkClicks: 0, impressions: 0, sales: 0 })
  for (const report of reports) {
    for (const row of report.regions) {
      if (!row.uf || !inside.has(row.campaignId)) continue
      const region = regionOf(row.uf)
      region.spend += row.spend
      region.linkClicks += row.linkClicks
      region.impressions += row.impressions
    }
  }
  for (const deal of deals) if (deal.uf && deal.step === 'sale') regionOf(deal.uf).sales++

  return {
    spend: total.spend,
    funnel,
    results: funnel[STEPS[kind].result],
    // Never both: the sale the CRM sends to Meta would count twice.
    revenue:
      kind === 'sales'
        ? total.purchaseValue
        : deals.reduce((sum, deal) => sum + (deal.step === 'sale' ? deal.value : 0), 0),
    hasCrm: reports.some((report) => report.crm !== null && accounts.has(report.id)),
    podium: podiumOf(kind, ads),
    campaigns: groupsOf(kind, ofKind, (ad) => [ad.campaignId, ad.campaignName]),
    companies: options.companyOf
      ? groupsOf(kind, ofKind, (ad) => {
          const company = options.companyOf!(ad.accountId)
          return [company, company]
        })
      : [],
    regions,
  }
}
