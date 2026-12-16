import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/platform-ads', () => ({ requireAdsOwner: async () => ({ userId: 'owner' }) }))
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({ rpc: mocks.rpc }) }))

import { POST } from './route'

const ANA = '11111111-1111-4111-8111-111111111111'
const send = (moves: unknown) =>
  POST(new Request('http://crm.test/r', { method: 'POST', body: JSON.stringify({ moves }) }))

beforeEach(() => mocks.rpc.mockReset())

describe('handing accounts over', () => {
  it('moves together and answers how to undo', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ account: 'act_1', previous: null }], error: null })
    const response = await send([{ account: 'act_1', manager: ANA }])
    expect(await response.json()).toEqual({ undo: [{ account: 'act_1', manager: null }] })
    expect(mocks.rpc).toHaveBeenCalledWith('assign_platform_ad_accounts', {
      p_accounts: ['act_1'],
      p_managers: [ANA],
      p_changed_by: 'owner',
    })
  })

  it('refuses bad requests before the database', async () => {
    for (const moves of [undefined, [], [{ account: 'act_1' }], [{ account: 'act_1', manager: 'ana' }], [null]]) {
      expect((await send(moves)).status).toBe(400)
    }
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('explains when the person lost access', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'invalid_manager' } })
    expect((await send([{ account: 'act_1', manager: ANA }])).status).toBe(409)
  })
})
