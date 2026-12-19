import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  own: null as null | { connection: { ad_account_id: string | null; currency: string }; client: object },
  linked: [] as { id: string; currency: string; open: () => object }[],
  asked: [] as string[],
  overview: vi.fn(),
  running: vi.fn(),
  creatives: vi.fn(),
}))
vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({ accountId: 'company-1' }),
  toErrorResponse: (error: unknown) => new Response(JSON.stringify({ error: String(error) }), { status: 500 }),
}))
vi.mock('@/lib/meta-ads', async (original) => ({
  ...(await original<typeof import('@/lib/meta-ads')>()),
  loadAdsConnection: async () => mocks.own,
}))
vi.mock('@/lib/platform-ads', () => ({
  loadLinkedAccounts: async (id: string) => {
    mocks.asked.push(id)
    return mocks.linked
  },
  cachedRows: (_key: string, _refresh: boolean, load: () => Promise<unknown>) => ({ at: 1, rows: load() }),
}))
vi.mock('@/lib/ads-overview-server', () => ({
  loadAccountOverview: mocks.overview,
  hasRunningAds: mocks.running,
  loadCreatives: mocks.creatives,
  parseAdIds: (value: string | null) => value?.split(',') ?? null,
}))

import { GET as active } from '@/app/api/integrations/meta-ads/active/route'
import { GET as creatives } from '@/app/api/integrations/meta-ads/creatives/route'
import { GET as overview } from '@/app/api/integrations/meta-ads/overview/route'
import { MetaAdsError } from '@/lib/meta-ads'

const linked = (id: string, currency = 'BRL') => ({ id, currency, open: () => ({}) })
const askOverview = async () => {
  const response = await overview(new Request('http://crm.test/r?since=2026-01-01&until=2026-01-02'))
  return { status: response.status, body: await response.json() }
}

beforeEach(() => {
  mocks.own = null
  mocks.linked = []
  mocks.asked = []
  mocks.overview.mockReset().mockImplementation(async (_client: object, { id }: { id: string }) => ({ id, ads: [] }))
  mocks.running.mockReset().mockResolvedValue(false)
  mocks.creatives.mockReset().mockResolvedValue([])
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('ads of a company on its dashboard', () => {
  it('stays closed without a connected account', async () => {
    expect(await (await active()).json()).toEqual({ active: false })
    expect((await askOverview()).status).toBe(404)
  })

  it('opens with an account given by the Central, even if another fails', async () => {
    mocks.linked = [linked('act_1'), linked('act_2')]
    mocks.running.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(true)
    expect(await (await active()).json()).toEqual({ active: true })
    expect(mocks.asked).toEqual(['company-1'])
  })

  it('joins the accounts of one currency, counting the sales of this company only', async () => {
    mocks.own = { connection: { ad_account_id: 'act_1', currency: 'BRL' }, client: {} }
    mocks.linked = [linked('act_1'), linked('act_2'), linked('act_3', 'USD')]
    const { body } = await askOverview()
    expect(body.accounts.map((item: { id: string }) => item.id)).toEqual(['act_1', 'act_2'])
    expect(body).toMatchObject({ currency: 'BRL', missing: 0, campaigns: true })
    for (const [, account] of mocks.overview.mock.calls) expect(account.crmAccountId).toBe('company-1')
  })

  it('tells how many did not answer, and who reconnects', async () => {
    mocks.linked = [linked('act_1'), linked('act_2')]
    mocks.overview.mockRejectedValueOnce(new MetaAdsError('x', true))
    expect((await askOverview()).body).toMatchObject({ missing: 1, campaigns: false })
    mocks.overview.mockRejectedValue(new MetaAdsError('x', true))
    const { status, body } = await askOverview()
    expect(status).toBe(502)
    expect(body).toMatchObject({ reconnect: false })
    expect(body.error).toContain('Malybo')
  })

  it('refuses creatives of an account that is not of the company', async () => {
    mocks.linked = [linked('act_1')]
    const ask = (account: string) => creatives(new Request(`http://crm.test/r?ads=1&account=${account}`))
    expect((await ask('act_9')).status).toBe(403)
    expect(mocks.creatives).not.toHaveBeenCalled()
    expect((await ask('act_1')).status).toBe(200)
  })
})
