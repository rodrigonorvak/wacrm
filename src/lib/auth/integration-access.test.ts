import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  support: null as null | { id: string; accountId: string; accountName: string; expiresAt: string },
  role: vi.fn(),
  calls: [] as { table: string; action: string; row?: Record<string, unknown>; account?: unknown }[],
  auditError: null as null | { message: string },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }) } }),
}))
vi.mock('./platform-admin', () => ({ getPlatformAdminSupportSession: async () => mocks.support }))
vi.mock('@/lib/auth/platform-admin', () => ({ getPlatformAdminSupportSession: async () => mocks.support }))
vi.mock('./account', async (original) => ({
  ...(await original<typeof import('./account')>()),
  requireRole: mocks.role,
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        mocks.calls.push({ table, action: 'insert', row })
        return { error: mocks.auditError }
      },
      delete: () => ({
        eq: async (_column: string, account: unknown) => {
          mocks.calls.push({ table, action: 'delete', account })
          return { error: null }
        },
      }),
    }),
  }),
}))

import { DELETE as disconnectAds } from '@/app/api/integrations/meta-ads/route'
import { DELETE as disconnectWhatsApp } from '@/app/api/whatsapp/config/route'
import { COMPANY_HEADER } from '@/lib/company-header'
import { isSupportRoute, minutesLeft } from '@/lib/support-access'
import { ForbiddenError } from './account'
import { requireIntegrationAccess } from './integration-access'

const ask = (company?: string) =>
  new Request('http://crm.test/r', { headers: company ? { [COMPANY_HEADER]: company } : {} })

beforeEach(() => {
  mocks.support = { id: 'session-1', accountId: 'client', accountName: 'Cliente', expiresAt: '2030-01-01' }
  mocks.role.mockReset().mockResolvedValue({ accountId: 'malybo', userId: 'owner-1', supabase: {} })
  mocks.calls = []
  mocks.auditError = null
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('integrations during a support access', () => {
  it('acts on the company being helped, not on the own one', async () => {
    expect(await requireIntegrationAccess(ask('client'))).toMatchObject({ accountId: 'client' })
    expect(mocks.role).not.toHaveBeenCalled()
  })

  it('never falls back to the own company once the access ended', async () => {
    mocks.support = null
    await expect(requireIntegrationAccess(ask('client'))).rejects.toBeInstanceOf(ForbiddenError)
    expect((await disconnectAds(ask('client'))).status).toBe(403)
    expect((await disconnectWhatsApp(ask('client'))).status).toBe(403)
    expect(mocks.calls).toEqual([])
  })

  it('asks for an administrator outside a support access', async () => {
    mocks.support = null
    mocks.role.mockRejectedValue(new ForbiddenError())
    await expect(requireIntegrationAccess(ask())).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('records the change before doing it', async () => {
    expect((await disconnectAds(ask('client'))).status).toBe(200)
    expect((await disconnectWhatsApp(ask('client'))).status).toBe(200)
    expect(mocks.calls.map(({ table, action }) => `${action} ${table}`)).toEqual([
      'insert platform_admin_access_audit',
      'delete meta_ads_connections',
      'insert platform_admin_access_audit',
      'delete whatsapp_config',
    ])
    expect(mocks.calls[0].row).toMatchObject({ admin_user_id: 'owner-1', account_id: 'client' })
    expect(mocks.calls.filter((call) => call.action === 'delete').every((call) => call.account === 'client')).toBe(true)
  })

  it('changes nothing when it cannot record', async () => {
    mocks.auditError = { message: 'x' }
    expect((await disconnectWhatsApp(ask('client'))).status).toBe(403)
    expect(mocks.calls.some((call) => call.action === 'delete')).toBe(false)
  })
})

describe('screens of a support access', () => {
  it('opens integrations and automations only', () => {
    expect(['/settings', '/automations', '/automations/new', '/automations/1/edit'].every(isSupportRoute)).toBe(true)
    const closed = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/pipelines/1', '/calendar', '/forms', '/monitor', '/more', '/automations/1/logs', '/broadcasts/ads']
    expect(closed.some(isSupportRoute)).toBe(false)
  })

  it('counts the minutes left', () => {
    expect(minutesLeft('2026-01-01T00:30:00Z', Date.parse('2026-01-01T00:00:30Z'))).toBe(30)
    expect(minutesLeft('2026-01-01T00:30:00Z', Date.parse('2026-01-01T01:00:00Z'))).toBe(0)
  })
})
