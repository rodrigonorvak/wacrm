import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  getSubscribedApps: vi.fn(),
  verifyPhoneNumber: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: table === 'profiles' ? { account_id: 'account-1' } : mocks.config,
        }),
      }
      return query
    },
  }),
}))
vi.mock('@/lib/auth/account', () => ({ toErrorResponse: vi.fn() }))
vi.mock('@/lib/auth/integration-access', () => ({ assertSameCompany: vi.fn() }))
vi.mock('@/lib/auth/platform-admin', () => ({ getPlatformAdminSupportSession: async () => null }))
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: vi.fn() }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'token' }))
vi.mock('@/lib/whatsapp/meta-api', () => ({
  getSubscribedApps: mocks.getSubscribedApps,
  verifyPhoneNumber: mocks.verifyPhoneNumber,
}))

import { GET } from './route'

async function check(config: Record<string, unknown>) {
  mocks.config = { phone_number_id: 'p1', waba_id: 'w1', access_token: 'x', registered_at: null, ...config }
  return (await GET(new Request('https://crm.example'))).json()
}

beforeEach(() => {
  mocks.verifyPhoneNumber.mockReset().mockResolvedValue({})
  mocks.getSubscribedApps.mockReset().mockResolvedValue([{ id: 'app' }])
})

describe('GET /api/whatsapp/config/verify-registration', () => {
  it('is live in coexistence without a registration date', async () => {
    expect((await check({ coexistence: true })).live).toBe(true)
  })

  it('still requires the registration date for other numbers', async () => {
    expect((await check({ coexistence: false })).live).toBe(false)
    expect((await check({ coexistence: false, registered_at: '2026-12-18' })).live).toBe(true)
  })

  it('reports a coexistence number that is not linked to the app', async () => {
    mocks.getSubscribedApps.mockResolvedValue([])
    const body = await check({ coexistence: true })
    expect(body.live).toBe(false)
    expect(body.errors).toHaveLength(1)
  })
})
