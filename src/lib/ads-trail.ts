import { costPerConversation, costPerLead, type AdNumbers, type Selection } from '@/lib/ads-table'
import type { AdLevel, AdRow } from '@/lib/meta-ads'

/** What was opened on the phone, from the outside in. */
export interface TrailStep {
  level: Exclude<AdLevel, 'ad'>
  id: string
  name: string
  accountId: string
}

const NEXT = { account: 'campaign', campaign: 'adset', adset: 'ad' } as const

/** The level on screen: inside the last thing opened, or the one chosen outside. */
export const levelOf = (trail: TrailStep[], outside: AdLevel): AdLevel => {
  const last = trail.at(-1)
  return last ? NEXT[last.level] : outside
}

export const openStep = (trail: TrailStep[], level: TrailStep['level'], row: AdRow): TrailStep[] => [
  ...trail,
  { level, id: row.id, name: row.name, accountId: row.accountId },
]

/** The same path as marks of the table, so phone and computer show the same rows. */
export function selectionOf(trail: TrailStep[]): Selection {
  const ids = (level: TrailStep['level']) => trail.filter((step) => step.level === level).map((step) => step.id)
  const last = trail.at(-1)
  return { account: last ? [last.accountId] : [], campaign: ids('campaign'), adset: ids('adset') }
}

export interface MainResult {
  one: string
  many: string
  count: number
  cost: number | null
}

/** The result a row is about: the one that came the most. */
export function mainResult(row: AdNumbers): MainResult {
  const results: MainResult[] = [
    { one: 'compra', many: 'compras', count: row.purchases, cost: row.purchases > 0 ? row.spend / row.purchases : null },
    { one: 'conversa', many: 'conversas', count: row.conversations, cost: costPerConversation(row) },
    { one: 'lead', many: 'leads', count: row.leads, cost: costPerLead(row) },
    {
      one: 'clique',
      many: 'cliques',
      count: row.linkClicks,
      cost: row.linkClicks > 0 ? row.spend / row.linkClicks : null,
    },
  ]
  const [purchases, chats, leads, clicks] = results
  const best = [purchases, chats, leads].reduce((top, item) => (item.count > top.count ? item : top))
  return best.count > 0 ? best : clicks
}
