import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  updateUserById: vi.fn(),
  insert: vi.fn(),
  invite: vi.fn(),
  profile: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: async () => ({ role: 'super_admin', userId: 'owner', areas: [] }),
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    auth: {
      admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser, updateUserById: mocks.updateUserById },
    },
    from: () => ({
      select: () => ({
        eq: (_column: string, value: string) => ({
          maybeSingle: async () => ({ data: value === 'owner' ? { account_id: 'malybo' } : mocks.profile, error: null }),
        }),
      }),
      insert: mocks.insert,
    }),
  }),
}))

vi.mock('@/lib/team-invites', async (load) => ({ ...(await load<object>()), sendInvite: mocks.invite }))

import { POST } from './route'

const create = (body: object) =>
  POST(new Request('http://crm.test/r', { method: 'POST', body: JSON.stringify(body) }))
const ANA = { name: 'Ana', email: 'Ana@Example.com', phone: '(11) 99900-0100', areas: ['ads'] }
const INVITE = { link: 'https://crm.test/convite/x', sent: true, detail: 'ok' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.invite.mockResolvedValue(INVITE)
  mocks.createUser.mockResolvedValue({ data: { user: { id: 'new-1' } }, error: null })
  mocks.deleteUser.mockResolvedValue({ error: null })
  mocks.updateUserById.mockResolvedValue({ error: null })
  mocks.insert.mockResolvedValue({ error: null })
  mocks.profile = { user_id: 'new-1', account_id: null, access_status: 'approved' }
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('POST /api/platform-admin/collaborators', () => {
  it('creates a panel login and sends the invite, never the password', async () => {
    const response = await create(ANA)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ id: 'new-1', email: 'ana@example.com', invite: INVITE })
    expect(mocks.createUser.mock.calls[0][0]).toMatchObject({ app_metadata: { platform_collaborator: true } })
    expect(mocks.insert).toHaveBeenCalledWith({ user_id: 'new-1', role: 'collaborator', areas: ['ads'], active: true })
    expect(mocks.invite).toHaveBeenCalledWith(expect.anything(), 'malybo', {
      userId: 'new-1', system: 'panel', phone: '+5511999000100', name: 'Ana',
    })
  })

  it('puts sales staff in the agency CRM as an agent, with no panel access', async () => {
    mocks.profile = { user_id: 'new-1', account_id: 'malybo' }
    expect((await create({ ...ANA, system: 'crm', areas: ['ads', 'users'] })).status).toBe(201)
    expect(mocks.createUser.mock.calls[0][0].app_metadata).toEqual({
      member_provisioning_account_id: 'malybo',
      member_provisioning_role: 'agent',
    })
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.invite.mock.calls[0][2]).toMatchObject({ system: 'crm' })
  })

  it('does not take over a login that already exists for sales', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists' } })
    expect((await create({ ...ANA, system: 'crm' })).status).toBe(409)
    expect(mocks.invite).not.toHaveBeenCalled()
  })

  it('undoes the login when the invite cannot be made', async () => {
    mocks.invite.mockRejectedValue(new Error('db'))
    expect((await create(ANA)).status).toBe(500)
    expect(mocks.deleteUser).toHaveBeenCalledWith('new-1')
  })

  it('keeps the password of someone who already uses the CRM', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists' } })
    mocks.profile = { user_id: 'old-1', account_id: 'acc', access_status: 'approved' }
    expect(await (await create(ANA)).json()).toEqual({ id: 'old-1', email: 'ana@example.com', invite: null })
    expect(mocks.invite).not.toHaveBeenCalled()
    expect(mocks.updateUserById).toHaveBeenCalledWith('old-1', { app_metadata: { platform_collaborator: true } })
  })

  it('does not release a login that is waiting or suspended', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists' } })
    mocks.profile = { user_id: 'old-1', account_id: 'acc', access_status: 'suspended' }
    expect((await create(ANA)).status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('never changes the owner into a collaborator', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists' } })
    mocks.insert.mockResolvedValue({ error: { code: '23505' } })
    expect((await create(ANA)).status).toBe(409)
    expect(mocks.deleteUser).not.toHaveBeenCalled()
    expect(mocks.updateUserById).not.toHaveBeenCalled()
  })

  it('undoes the login when the profile came with an account', async () => {
    mocks.profile = { user_id: 'new-1', account_id: 'acc', access_status: 'pending' }
    expect((await create(ANA)).status).toBe(500)
    expect(mocks.deleteUser).toHaveBeenCalledWith('new-1')
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('asks for the name, phone, e-mail and areas', async () => {
    expect((await create({ ...ANA, name: ' ' })).status).toBe(400)
    expect((await create({ ...ANA, email: 'ana' })).status).toBe(400)
    expect((await create({ ...ANA, phone: '99900' })).status).toBe(400)
    expect((await create({ ...ANA, areas: [] })).status).toBe(400)
    expect(mocks.createUser).not.toHaveBeenCalled()
  })
})
