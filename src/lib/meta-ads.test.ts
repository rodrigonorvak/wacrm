import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: vi.fn() }))

import {
  fillDays,
  listAdAccounts,
  loadAdsAccountRow,
  loadAdsLevel,
  loadAdsReport,
  parseRange,
  toBudget,
  toMetrics,
} from './meta-ads'

const client = { base: 'https://graph.test/v25.0', token: 'tok', proof: 'proof' }

afterEach(() => vi.unstubAllGlobals())

describe('meta ads', () => {
  it('does not count the same result twice', () => {
    const metrics = toMetrics({
      spend: '100.50',
      actions: [
        { action_type: 'lead', value: '4' },
        { action_type: 'onsite_conversion.lead_grouped', value: '4' },
        { action_type: 'purchase', value: '2' },
        { action_type: 'omni_purchase', value: '2' },
        { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '7' },
      ],
      action_values: [{ action_type: 'omni_purchase', value: '300' }],
    })
    expect(metrics).toMatchObject({ spend: 100.5, leads: 4, purchases: 2, conversations: 7, purchaseValue: 300 })
  })

  it('is all zero when nothing ran', () => {
    expect(Object.values(toMetrics(undefined)).every((value) => value === 0)).toBe(true)
  })

  it('keeps the days without spend', () => {
    expect(fillDays('2026-02-27', '2026-03-01', [{ date_start: '2026-02-28', spend: '9' }])).toEqual([
      { day: '2026-02-27', spend: 0 },
      { day: '2026-02-28', spend: 9 },
      { day: '2026-03-01', spend: 0 },
    ])
  })

  it('refuses bad ranges', () => {
    expect(parseRange('2026-01-01', '2026-01-31')).not.toBeNull()
    expect(parseRange('2026-02-01', '2026-01-31')).toBeNull()
    expect(parseRange('2020-01-01', '2026-01-31')).toBeNull()
    expect(parseRange('x', null)).toBeNull()
  })

  it('reads every page and never puts the token in the URL', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: 'act_1', name: 'A', currency: 'BRL' }], paging: { next: 'x', cursors: { after: 'c1' } } }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{ id: 'act_2' }] }) })
    vi.stubGlobal('fetch', fetchMock)
    const accounts = await listAdAccounts(client)
    expect(accounts.map((account) => account.id)).toEqual(['act_1', 'act_2'])
    expect(fetchMock.mock.calls[1][0]).toContain('after=c1')
    expect(fetchMock.mock.calls[0][0]).not.toContain('tok')
  })

  it('tells when the login expired', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 190, message: 'expirou' } }) })))
    await expect(listAdAccounts(client)).rejects.toMatchObject({ expired: true })
  })

  it('joins status and sorts campaigns by spend', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => {
        if (url.includes('/campaigns?')) return { data: [{ id: '1', effective_status: 'PAUSED' }, { id: '2', effective_status: 'ACTIVE' }] }
        if (url.includes('level=campaign')) return { data: [{ campaign_id: '1', campaign_name: 'a', spend: '5' }, { campaign_id: '2', campaign_name: 'b', spend: '10' }] }
        return { data: [{ spend: '15', date_start: '2026-01-01' }] }
      },
    })))
    const report = await loadAdsReport(client, 'act_1', '2026-01-01', '2026-01-01')
    expect(report.totals.spend).toBe(15)
    expect(report.campaigns.map((campaign) => [campaign.id, campaign.status])).toEqual([['2', 'ACTIVE'], ['1', 'PAUSED']])
  })

  const withApp = { ...client, appToken: 'app|secret' }
  const answer = (handler: (url: string) => { status?: number; body: unknown }) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const { status = 200, body } = handler(url)
        return new Response(JSON.stringify(body), { status })
      }),
    )
  const refused = { status: 403, body: { error: { message: '(#200) Missing Permissions', code: 200 } } }

  it('reads the accounts marked in the login when Meta refuses the list', async () => {
    answer((url) => {
      if (url.includes('/me/adaccounts')) return refused
      if (url.includes('/debug_token')) {
        return { body: { data: { scopes: ['ads_read'], granular_scopes: [{ scope: 'ads_read', target_ids: ['123'] }] } } }
      }
      return { body: { id: 'act_123', name: 'Conta', currency: 'BRL' } }
    })
    expect(await listAdAccounts(withApp)).toEqual([{ id: 'act_123', name: 'Conta', currency: 'BRL' }])
  })

  it('says which permission is missing', async () => {
    answer((url) =>
      url.includes('/debug_token') ? { body: { data: { scopes: ['business_management'] } } } : refused,
    )
    await expect(listAdAccounts(withApp)).rejects.toThrow(/ads_read.*business_management/)
  })

  it('lists what did not run and keeps the parents of each ad', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          url.includes('/insights')
            ? { data: [{ ad_id: 'a1', ad_name: 'A', adset_id: 's1', campaign_id: 'c1', spend: '3' }] }
            : url.includes('/ads')
              ? { data: [{ id: 'a2', name: 'B', effective_status: 'PAUSED', adset_id: 's2', campaign_id: 'c1' }] }
              : {},
      })),
    )
    const range = { since: '2026-01-01', until: '2026-01-02' }
    const rows = await loadAdsLevel(client, { id: 'act_1', currency: 'BRL' }, 'ad', range, true)
    expect(rows.map((row) => [row.id, row.adsetId, row.campaignId, row.spend])).toEqual([
      ['a1', 's1', 'c1', 3],
      ['a2', 's2', 'c1', 0],
    ])
    const account = await loadAdsAccountRow(client, 'act_1', range, Promise.resolve([{ ...rows[0], leadSpend: 3 }]))
    expect(account).toMatchObject({ id: 'act_1', spend: 3, leadSpend: 3 })
  })

  it('reads budgets in the cents of each currency', () => {
    expect(toBudget({ daily_budget: '5000' }, 'BRL')).toEqual({ value: 50, kind: 'daily' })
    expect(toBudget({ daily_budget: '0', lifetime_budget: '5000' }, 'JPY')).toEqual({ value: 5000, kind: 'lifetime' })
    expect(toBudget({}, 'BRL')).toBeNull()
  })
})
