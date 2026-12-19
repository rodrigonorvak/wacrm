import { describe, expect, it } from 'vitest'
import { costPerLead, insideSelection, NO_SELECTION, roas, select, statusOf, totalsByCurrency } from './ads-table'
import type { AdRow } from './meta-ads'

const row = (over: Partial<AdRow>): AdRow => ({
  id: 'c1',
  name: 'Campanha',
  status: 'ACTIVE',
  accountId: 'act_1',
  campaignId: 'c1',
  adsetId: '',
  budget: null,
  spend: 0,
  reach: 0,
  impressions: 0,
  linkClicks: 0,
  pageViews: 0,
  carts: 0,
  checkouts: 0,
  conversations: 0,
  leads: 0,
  purchases: 0,
  purchaseValue: 0,
  leadSpend: 0,
  conversationSpend: 0,
  ...over,
})

describe('ads table', () => {
  it('never adds two currencies together', () => {
    const rows = [row({ spend: 10 }), row({ spend: 5 }), row({ spend: 50, accountId: 'act_2' })]
    const totals = totalsByCurrency(rows, (id) => (id === 'act_2' ? 'USD' : 'BRL'))
    expect(totals.map((total) => [total.currency, total.count, total.spend])).toEqual([
      ['USD', 1, 50],
      ['BRL', 2, 15],
    ])
    expect(totals[0]).not.toHaveProperty('reach')
  })

  it('costs a lead only with what brought leads', () => {
    const [total] = totalsByCurrency([row({ spend: 100, leadSpend: 100, leads: 10 }), row({ spend: 900 })], () => 'BRL')
    expect(costPerLead(total)).toBe(10)
    expect(costPerLead(row({ spend: 900 }))).toBeNull()
    expect(roas(row({ spend: 900 }))).toBeNull()
  })

  it('narrows each level by the marks above it', () => {
    const marks = select(select(NO_SELECTION, 'account', ['act_1']), 'campaign', ['c1'])
    expect(insideSelection(row({}), 'campaign', marks)).toBe(true)
    expect(insideSelection(row({ accountId: 'act_2' }), 'campaign', marks)).toBe(false)
    expect(insideSelection(row({ campaignId: 'c2' }), 'adset', marks)).toBe(false)
    expect(select(marks, 'account', ['act_2']).campaign).toEqual([])
  })

  it('reads account and campaign status', () => {
    expect(statusOf({ status: '1' }, 'account').group).toBe('active')
    expect(statusOf({ status: 'ADSET_PAUSED' }, 'ad').group).toBe('paused')
    expect(statusOf({ status: '' }, 'ad').label).toBe('Sem status')
  })
})
