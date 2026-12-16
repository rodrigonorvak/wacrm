import { beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '11111111-1111-4111-8111-111111111111'
const mocks = vi.hoisted(() => ({
  role: 'super_admin',
  tables: {} as Record<string, unknown>,
  removed: vi.fn(),
  rpc: vi.fn(),
  deleteUser: vi.fn(),
  updateUserById: vi.fn(),
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: async () => ({ role: mocks.role, userId: 'owner', areas: ['users'] }),
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    auth: { admin: { deleteUser: mocks.deleteUser, updateUserById: mocks.updateUserById } },
    rpc: mocks.rpc,
    from: (table: string) => {
      const result = { data: mocks.tables[table] ?? null, error: null }
      const query = {
        select: () => query,
        delete: () => {
          mocks.removed(table)
          return query
        },
        eq: () => query,
        maybeSingle: async () => result,
        then: (resolve: (value: unknown) => void) => resolve(result),
      }
      return query
    },
  }),
}))

import { DELETE } from './route'

const remove = (id = ID) =>
  DELETE(new Request('http://crm.test/r', { method: 'DELETE' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.role = 'super_admin'
  mocks.tables = {
    platform_admins: { user_id: ID },
    profiles: { account_id: null },
    platform_ad_accounts: [{ ad_account_id: 'act_1' }, { ad_account_id: 'act_2' }],
  }
  mocks.rpc.mockResolvedValue({ error: null })
  mocks.deleteUser.mockResolvedValue({ error: null })
  mocks.updateUserById.mockResolvedValue({ error: null })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('DELETE /api/platform-admin/collaborators/[id]', () => {
  it('frees the ad accounts and deletes a login made for the panel', async () => {
    expect((await remove()).status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('assign_platform_ad_accounts', {
      p_accounts: ['act_1', 'act_2'],
      p_managers: [null, null],
      p_changed_by: 'owner',
    })
    expect(mocks.deleteUser).toHaveBeenCalledWith(ID)
  })

  it('keeps the login of someone who has a CRM account', async () => {
    mocks.tables.profiles = { account_id: 'acc' }
    expect((await remove()).status).toBe(200)
    expect(mocks.deleteUser).not.toHaveBeenCalled()
    expect(mocks.removed).toHaveBeenCalledWith('platform_admins')
    expect(mocks.updateUserById).toHaveBeenCalledWith(ID, { app_metadata: { platform_collaborator: false } })
  })

  it('does not delete the login when the accounts could not be freed', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'down' } })
    expect((await remove()).status).toBe(500)
    expect(mocks.deleteUser).not.toHaveBeenCalled()
  })

  it('refuses owners, unknown people and anyone who is not the owner', async () => {
    mocks.tables.platform_admins = null
    expect((await remove()).status).toBe(404)
    expect((await remove('x')).status).toBe(404)
    mocks.role = 'collaborator'
    expect((await remove()).status).toBe(403)
    expect(mocks.deleteUser).not.toHaveBeenCalled()
    expect(mocks.removed).not.toHaveBeenCalled()
  })
})
