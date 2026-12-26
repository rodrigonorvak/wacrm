import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), status: 'approved' }))

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: mocks.exchange,
      getUser: async () => ({ data: { user: { id: 'u1', user_metadata: {}, app_metadata: {} } } }),
    },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: table === 'profiles' ? { access_status: mocks.status, avatar_url: null } : { company: 'A', phone: '1' },
          error: null,
        }),
      }
      return query
    },
  }),
}))

import { GET } from './route'

const open = async (query: string) => {
  const response = await GET(new NextRequest(`https://crm.test/auth/callback?${query}`))
  return response.headers.get('location')
}

describe('auth callback', () => {
  beforeEach(() => {
    mocks.exchange.mockReset().mockResolvedValue({ error: null })
    mocks.status = 'approved'
  })

  it('takes the password link to the page that makes a new password', async () => {
    expect(await open('code=c&next=/reset-password')).toBe('https://crm.test/reset-password')
  })

  it('lets somebody waiting for approval make a new password', async () => {
    mocks.status = 'pending'
    expect(await open('code=c&next=/reset-password')).toBe('https://crm.test/reset-password')
    expect(await open('code=c')).toBe('https://crm.test/account-pending')
  })

  it('explains an expired or reused password link', async () => {
    expect(await open('error=access_denied&next=/reset-password')).toBe('https://crm.test/reset-password?invalid=1')
    mocks.exchange.mockResolvedValue({ error: { message: 'expired' } })
    expect(await open('code=c&next=/reset-password')).toBe('https://crm.test/reset-password?invalid=1')
  })

  it('keeps the Google login as it was', async () => {
    expect(await open('code=c')).toBe('https://crm.test/dashboard')
    expect(await open('error=x')).toBe('https://crm.test/login?error=x')
  })
})
