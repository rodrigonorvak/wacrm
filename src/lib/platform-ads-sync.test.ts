import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  updates: [] as { table: string; values: Record<string, unknown>; filters: unknown[] }[],
}))

vi.mock('@/lib/auth/platform-admin', () => ({ requirePlatformAdmin: vi.fn() }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (value: string) => value, encrypt: (value: string) => value }))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {}
      const filters: unknown[] = []
      for (const step of ['select', 'order', 'not', 'is', 'upsert']) query[step] = () => query
      for (const step of ['eq', 'in']) {
        query[step] = (...args: unknown[]) => {
          filters.push(args)
          return query
        }
      }
      query.update = (values: Record<string, unknown>) => {
        mocks.updates.push({ table, values, filters })
        return query
      }
      query.then = (done: (value: unknown) => unknown) => done({ data: mocks.tables[table] ?? [], error: null })
      return query
    },
  }),
}))

import { syncPlatformAds } from './platform-ads'

type Answer = { status?: number; body: unknown }
const fail = (code: number, error_subcode?: number): Answer => ({
  status: 400,
  body: { error: { message: 'x', code, error_subcode } },
})
const grant = (ids: string[]): Answer => ({
  body: { data: { scopes: ['ads_read'], granular_scopes: [{ scope: 'ads_read', target_ids: ids }] } },
})

/** What Meta answers for the list, the login check and the account itself. */
function meta(list: Answer, login: Answer = grant([]), account: Answer = fail(100)) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const answer = url.includes('me/adaccounts') ? list : url.includes('debug_token') ? login : account
      return { ok: !answer.status, status: answer.status ?? 200, json: async () => answer.body }
    }),
  )
}

const released = () => mocks.updates.filter((update) => update.values.platform_connection_id === null)

beforeEach(() => {
  mocks.updates = []
  mocks.tables = {
    platform_ads_connections: [{ id: 'p1', business_name: 'P', platform_app_id: 'app', access_token_enc: 'tok' }],
    platform_meta_apps: [{ id: 'app', app_id: '1', api_version: 'v25.0', app_secret_encrypted: 'secret' }],
    platform_ad_accounts: [
      { ad_account_id: 'act_1', name: 'A', currency: 'BRL', status: 1, platform_connection_id: 'p1', account_id: null },
    ],
  }
})
afterEach(() => vi.unstubAllGlobals())

describe('sync of a portfolio whose contract ended', () => {
  it.each([
    ['the client removed the app', () => meta(fail(190, 458))],
    ['the login has no account left', () => meta({ body: { data: [] } })],
    ['every account is refused', () => meta({ body: { data: [] } }, grant(['1']), fail(100, 33))],
  ])('takes the accounts out when %s', async (_name, prepare) => {
    prepare()
    const warnings = await syncPlatformAds()
    expect(released()).toHaveLength(1)
    expect(released()[0].filters).toEqual([['platform_connection_id', 'p1']])
    expect(warnings[0]).toMatchObject({ name: 'P', message: expect.stringContaining('saíram da Central') })
  })

  it.each([
    ['the login expired', () => meta(fail(190, 463))],
    ['the password changed', () => meta(fail(190, 460))],
    ['Meta is limiting calls', () => meta(fail(17), grant(['1']), fail(17))],
    ['Meta does not confirm the login', () => meta({ body: { data: [] } }, fail(2))],
    ['the question itself was wrong', () => meta({ body: { data: [] } }, grant(['1']), fail(100))],
    ['Meta is down for the account', () => meta({ body: { data: [] } }, grant(['1']), fail(2))],
  ])('keeps the accounts when %s', async (_name, prepare) => {
    prepare()
    const warnings = await syncPlatformAds()
    expect(released()).toHaveLength(0)
    expect(warnings).toHaveLength(1)
  })

  it('says it only once', async () => {
    mocks.tables.platform_ad_accounts = []
    meta({ body: { data: [] } })
    expect(await syncPlatformAds()).toEqual([])
    expect(released()).toHaveLength(0)
  })
})
