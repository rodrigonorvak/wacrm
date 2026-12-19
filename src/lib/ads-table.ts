import type { AdLevel, AdRow } from '@/lib/meta-ads'

export type StatusGroup = 'active' | 'paused' | 'issue' | 'other'

const ENTITY_STATUS: Record<string, [string, StatusGroup]> = {
  ACTIVE: ['Ativo', 'active'],
  PAUSED: ['Pausado', 'paused'],
  CAMPAIGN_PAUSED: ['Campanha pausada', 'paused'],
  ADSET_PAUSED: ['Conjunto pausado', 'paused'],
  ARCHIVED: ['Arquivado', 'other'],
  DELETED: ['Excluído', 'other'],
  IN_PROCESS: ['Processando', 'other'],
  PENDING_REVIEW: ['Em análise', 'other'],
  PREAPPROVED: ['Pré-aprovado', 'other'],
  WITH_ISSUES: ['Com problema', 'issue'],
  DISAPPROVED: ['Reprovado', 'issue'],
  PENDING_BILLING_INFO: ['Falta pagamento', 'issue'],
}

const ACCOUNT_STATUS: Record<string, [string, StatusGroup]> = {
  1: ['Ativa', 'active'],
  2: ['Desativada', 'issue'],
  3: ['Pagamento pendente', 'issue'],
  7: ['Em análise', 'issue'],
  8: ['Acerto pendente', 'issue'],
  9: ['Em carência', 'issue'],
  100: ['Encerrando', 'other'],
  101: ['Encerrada', 'other'],
}

export function statusOf(row: Pick<AdRow, 'status'>, level: AdLevel): { label: string; group: StatusGroup } {
  const [label, group] = (level === 'account' ? ACCOUNT_STATUS : ENTITY_STATUS)[row.status] ?? ['Sem status', 'other']
  return { label, group }
}

const SUMMED = [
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
  'leadSpend',
  'conversationSpend',
] as const

export type AdNumbers = Record<(typeof SUMMED)[number], number>

export interface AdTotals extends AdNumbers {
  currency: string
  count: number
}

/** One line per currency, biggest spend first. Reach is never added up. */
export function totalsByCurrency(rows: AdRow[], currencyOf: (accountId: string) => string): AdTotals[] {
  const totals = new Map<string, AdTotals>()
  for (const row of rows) {
    const currency = currencyOf(row.accountId)
    let total = totals.get(currency)
    if (!total) {
      total = { currency, count: 0 } as AdTotals
      for (const key of SUMMED) total[key] = 0
      totals.set(currency, total)
    }
    total.count++
    for (const key of SUMMED) total[key] += row[key]
  }
  return [...totals.values()].sort((a, b) => b.spend - a.spend)
}

/** Null when there is nothing to divide by: the screen shows a dash. */
const ratio = (value: number, by: number) => (by > 0 ? value / by : null)

export const ctr = (row: AdNumbers) => ratio(row.linkClicks * 100, row.impressions)
export const cpm = (row: AdNumbers) => ratio(row.spend * 1000, row.impressions)
export const costPerLead = (row: AdNumbers) => (row.leadSpend > 0 ? ratio(row.leadSpend, row.leads) : null)
export const costPerConversation = (row: AdNumbers) =>
  row.conversationSpend > 0 ? ratio(row.conversationSpend, row.conversations) : null
export const roas = (row: AdNumbers) => (row.purchaseValue > 0 ? ratio(row.purchaseValue, row.spend) : null)

export type Selection = Record<Exclude<AdLevel, 'ad'>, string[]>
export const NO_SELECTION: Selection = { account: [], campaign: [], adset: [] }

/** What was marked in the levels above limits what this level shows. */
export function insideSelection(row: AdRow, level: AdLevel, selection: Selection): boolean {
  if (level === 'account') return true
  if (selection.account.length > 0 && !selection.account.includes(row.accountId)) return false
  if (level === 'campaign') return true
  if (selection.campaign.length > 0 && !selection.campaign.includes(row.campaignId)) return false
  if (level === 'adset') return true
  return selection.adset.length === 0 || selection.adset.includes(row.adsetId)
}

/** Changing a level drops the marks below it, which may no longer belong to it. */
export function select(selection: Selection, level: keyof Selection, ids: string[]): Selection {
  if (level === 'account') return { account: ids, campaign: [], adset: [] }
  if (level === 'campaign') return { ...selection, campaign: ids, adset: [] }
  return { ...selection, adset: ids }
}
