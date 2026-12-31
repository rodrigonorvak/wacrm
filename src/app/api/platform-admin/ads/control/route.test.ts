import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const mocks = vi.hoisted(() => ({
  role: 'super_admin',
  areas: [] as string[],
  manager: 'u1' as string | null,
  entity: {} as Record<string, unknown>,
  canManage: true as boolean | null,
  graphGet: vi.fn(),
  graphPost: vi.fn(),
  logs: [] as Record<string, unknown>[],
  logFails: false,
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: async () => ({ role: mocks.role, areas: mocks.areas, userId: 'u1' }),
}))
vi.mock('@/lib/meta-ads', async (original) => ({
  ...(await original<typeof import('@/lib/meta-ads')>()),
  metaAdsClient: () => ({}),
  graphGet: mocks.graphGet,
  graphPost: mocks.graphPost,
  readCanManage: async () => mocks.canManage,
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (value: string) => value }))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      let patch: Row | null = null
      let inserted: Row | null = null
      const data = () =>
        table === 'platform_ad_accounts'
          ? [
              {
                ad_account_id: 'act_11111',
                name: 'Conta',
                currency: 'BRL',
                status: 1,
                manager_user_id: mocks.manager,
                connection: { id: 'p1', platform_app_id: 'app', access_token_enc: 'x' },
              },
            ]
          : table === 'platform_meta_apps'
            ? [{ id: 'app' }]
            : table === 'profiles'
              ? [{ user_id: 'u1', full_name: 'Ana', email: 'a@x' }]
              : mocks.logs
      const query: Row = {}
      for (const step of ['select', 'order', 'not', 'in', 'limit']) query[step] = () => query
      query.eq = () => {
        if (patch) Object.assign(mocks.logs.at(-1)!, patch)
        return query
      }
      query.insert = (row: Row) => {
        inserted = { id: mocks.logs.length + 1, created_at: '2026-12-31T10:00:00Z', status: 'started', ...row }
        return query
      }
      query.update = (row: Row) => ((patch = row), query)
      query.single = async () => {
        if (mocks.logFails) return { data: null, error: new Error('db') }
        mocks.logs.push(inserted!)
        return { data: inserted, error: null }
      }
      query.then = (done: (value: unknown) => unknown) => done({ data: data(), error: null })
      return query
    },
  }),
}))

import { MetaAdsError } from '@/lib/meta-ads'
import { GET, PATCH } from './route'

const ID = '120000000001'
const target = { level: 'campaign', id: ID, account: 'act_11111' }
const send = async (body: unknown) => {
  const response = await PATCH(new Request('http://crm.test/r', { method: 'PATCH', body: JSON.stringify(body) }))
  return { status: response.status, body: await response.json() }
}
const read = () => GET(new Request(`http://crm.test/r?${new URLSearchParams(target)}`))

beforeEach(() => {
  Object.assign(mocks, { role: 'super_admin', areas: [], manager: 'u1', canManage: true, logs: [], logFails: false })
  mocks.entity = { id: ID, name: 'C', status: 'ACTIVE', effective_status: 'ACTIVE', account_id: '11111', daily_budget: '5000' }
  mocks.graphGet.mockReset().mockImplementation(async () => ({ ...mocks.entity }))
  mocks.graphPost.mockReset().mockImplementation(async (_client: unknown, _id: string, patch: Row) => {
    Object.assign(mocks.entity, patch, patch.status ? { effective_status: patch.status } : {})
    return { success: true }
  })
})

describe('who can change', () => {
  it('refuses who does not have the Anúncios area', async () => {
    mocks.role = 'collaborator'
    expect((await read()).status).toBe(403)
    expect((await send({ ...target, action: 'pause' })).status).toBe(403)
    expect(mocks.graphGet).not.toHaveBeenCalled()
  })

  it('lets a collaborator change only the accounts handed over', async () => {
    Object.assign(mocks, { role: 'collaborator', areas: ['ads'] })
    expect((await send({ ...target, action: 'pause' })).status).toBe(200)
    for (const manager of ['u2', null]) {
      mocks.manager = manager
      expect((await read()).status).toBe(403)
      expect((await send({ ...target, action: 'activate' })).status).toBe(403)
      expect((await send({ ...target, account: 'act_99999', action: 'activate' })).status).toBe(403)
    }
    expect(mocks.graphPost).toHaveBeenCalledTimes(1)
  })

  it('refuses an item of another account reached by the same login', async () => {
    mocks.entity.account_id = '22222'
    expect((await send({ ...target, action: 'pause' })).status).toBe(403)
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })
})

describe('changing', () => {
  it('pauses, records who did it and answers with the new state', async () => {
    const { body } = await send({ ...target, action: 'pause' })
    expect(mocks.graphPost).toHaveBeenCalledWith(expect.anything(), ID, { status: 'PAUSED' })
    expect(body.state).toMatchObject({ on: false, status: 'PAUSED' })
    expect(body.changes[0]).toMatchObject({ action: 'pause', by: 'Ana' })
    expect(mocks.logs[0]).toMatchObject({ status: 'ok', params: { usuario: 'u1', origem: 'central' } })
  })

  it('does nothing when it is already so', async () => {
    expect((await send({ ...target, action: 'activate' })).status).toBe(200)
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('changes the budget, keeping what it was', async () => {
    const { body } = await send({ ...target, action: 'budget', value: 6000, expected: 5000 })
    expect(mocks.graphPost).toHaveBeenCalledWith(expect.anything(), ID, { daily_budget: '6000' })
    expect(body.changes[0]).toMatchObject({ action: 'budget', before: 5000, after: 6000 })
  })

  it('stops when the budget changed meanwhile, or the jump is too big', async () => {
    expect((await send({ ...target, action: 'budget', value: 6000, expected: 4000 })).status).toBe(409)
    expect((await send({ ...target, action: 'budget', value: 50001, expected: 5000 })).status).toBe(400)
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('refuses bad requests', async () => {
    for (const body of [
      null,
      { ...target },
      { ...target, action: 'delete' },
      { ...target, id: '../me', action: 'pause' },
      { ...target, level: 'account', action: 'pause' },
      { ...target, level: 'ad', action: 'budget', value: 1, expected: 1 },
      { ...target, action: 'budget', value: 1.5, expected: 5000 },
      { ...target, action: 'budget', value: '6000', expected: 5000 },
    ]) {
      expect((await send(body)).status).toBe(400)
    }
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('changes nothing without permission or without the log', async () => {
    mocks.canManage = false
    expect((await send({ ...target, action: 'pause' })).status).toBe(403)
    Object.assign(mocks, { canManage: true, logFails: true })
    expect((await send({ ...target, action: 'pause' })).status).toBe(500)
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('says why Meta refused, and records it', async () => {
    mocks.graphPost.mockRejectedValue(new MetaAdsError('Budget too low', false, 100))
    const { status, body } = await send({ ...target, action: 'budget', value: 100, expected: 5000 })
    expect(status).toBe(400)
    expect(body.error).toContain('Budget too low')
    expect(mocks.logs[0].status).toBe('error')
  })

  it('warns that it may have worked when Meta does not answer', async () => {
    mocks.graphPost.mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' }))
    const { status, body } = await send({ ...target, action: 'pause' })
    expect(status).toBe(504)
    expect(body.error).toContain('pode ter sido feita')
  })
})
