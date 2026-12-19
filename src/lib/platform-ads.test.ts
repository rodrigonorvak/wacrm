import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ role: 'super_admin', areas: [] as string[], tables: {} as Record<string, unknown[]> }))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: vi.fn(async () => ({ role: mocks.role, areas: mocks.areas, userId: 'u1' })),
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (value: string) => value, encrypt: (value: string) => value }))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {}
      for (const step of ['select', 'order', 'not', 'in', 'is', 'eq']) query[step] = () => query
      query.then = (done: (value: unknown) => unknown) => done({ data: mocks.tables[table] ?? [], error: null })
      return query
    },
  }),
}))

import { GET as overview } from '@/app/api/platform-admin/ads/route'
import { GET } from '@/app/api/platform-admin/ads/report/route'
import { mapPool } from './map-pool'
import { cachedRows } from './platform-ads'

const ask = (accounts: string) =>
  GET(new Request(`http://crm.test/r?level=campaign&since=2026-01-01&until=2026-01-02&accounts=${accounts}`))

const stored = (id: string, connection: string | null) => ({
  ad_account_id: id,
  name: id,
  currency: 'BRL',
  status: 1,
  platform_connection_id: connection,
  account_id: null,
  crm_account_id: null as string | null,
  manager_user_id: null as string | null,
  last_synced_at: null,
})

beforeEach(() => {
  mocks.role = 'super_admin'
  mocks.areas = []
  mocks.tables = {
    platform_ads_connections: [{ id: 'p1', business_name: 'P', platform_app_id: 'app', access_token_enc: 'tok' }],
    platform_meta_apps: [{ id: 'app', app_id: '1', api_version: 'v25.0', app_secret_encrypted: null }],
    platform_ad_accounts: [stored('act_1', 'p1'), stored('act_2', 'p1'), stored('act_3', null)],
  }
})
afterEach(() => vi.unstubAllGlobals())

describe('platform ads report', () => {
  it('is only for the owner', async () => {
    mocks.role = 'support'
    expect((await ask('act_1')).status).toBe(403)
  })

  it('refuses accounts without a connection and unknown ones', async () => {
    expect((await ask('act_3')).status).toBe(403)
    expect((await ask('act_1,act_9')).status).toBe(403)
    expect((await ask('')).status).toBe(400)
  })

  it('keeps the other accounts when one fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('act_2')) {
          return { ok: false, status: 400, json: async () => ({ error: { message: 'x', code: 190 } }) }
        }
        if (url.includes('/insights')) {
          return { ok: true, json: async () => ({ data: [{ campaign_id: 'c1', campaign_name: 'C', spend: '12' }] }) }
        }
        return { ok: true, json: async () => ({ id: 'c1', effective_status: 'ACTIVE', daily_budget: '5000' }) }
      }),
    )
    const body = await (await ask('act_1,act_2')).json()
    expect(body.accounts[0].rows[0]).toMatchObject({
      id: 'c1',
      spend: 12,
      status: 'ACTIVE',
      accountId: 'act_1',
      budget: { value: 50, kind: 'daily' },
    })
    expect(body.accounts[1]).toMatchObject({ id: 'act_2', rows: [], reconnect: true })
  })
})

describe('traffic manager', () => {
  beforeEach(() => {
    mocks.role = 'collaborator'
    mocks.areas = ['ads']
    mocks.tables.platform_ad_accounts = [
      { ...stored('act_1', 'p1'), manager_user_id: 'u1' },
      { ...stored('act_2', 'p1'), manager_user_id: 'u2' },
      stored('act_4', 'p1'),
    ]
  })

  it('sees only the accounts handed over, without the portfolios', async () => {
    const body = await (await overview()).json()
    expect(body.accounts.map((account: { id: string }) => account.id)).toEqual(['act_1'])
    expect(body).toMatchObject({ connections: [], login: null, canManage: false })
  })

  it('gets 403 for any other account, before Meta is called', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect((await ask('act_2')).status).toBe(403)
    expect((await ask('act_1,act_4')).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('loses everything without the area', async () => {
    mocks.areas = ['users']
    expect((await ask('act_1')).status).toBe(403)
    expect((await overview()).status).toBe(403)
  })
})

describe('helpers', () => {
  it('runs at most five at a time, in order', async () => {
    let running = 0
    let most = 0
    const result = await mapPool([1, 2, 3, 4, 5, 6, 7, 8], 5, async (item) => {
      most = Math.max(most, ++running)
      await new Promise((done) => setTimeout(done, 1))
      running--
      return item * 2
    })
    expect(most).toBe(5)
    expect(result).toEqual([2, 4, 6, 8, 10, 12, 14, 16])
  })

  it('caches answers, not failures', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue([])
    await expect(cachedRows('k', false, load).rows).rejects.toThrow()
    await cachedRows('k', false, load).rows
    await cachedRows('k', false, load).rows
    expect(load).toHaveBeenCalledTimes(2)
    await cachedRows('k', true, load).rows
    expect(load).toHaveBeenCalledTimes(3)
  })
})
