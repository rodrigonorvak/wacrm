import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  updateUserById: vi.fn(),
  insert: vi.fn(),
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
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.profile, error: null }) }) }),
      insert: mocks.insert,
    }),
  }),
}))

import { POST } from './route'

const create = (body: object) =>
  POST(new Request('http://crm.test/r', { method: 'POST', body: JSON.stringify(body) }))
const ANA = { name: 'Ana', email: 'Ana@Example.com', areas: ['ads'] }

beforeEach(() => {
  mocks.createUser.mockResolvedValue({ data: { user: { id: 'new-1' } }, error: null })
  mocks.deleteUser.mockResolvedValue({ error: null })
  mocks.updateUserById.mockResolvedValue({ error: null })
  mocks.insert.mockResolvedValue({ error: null })
  mocks.profile = { user_id: 'new-1', account_id: null, access_status: 'approved' }
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('POST /api/platform-admin/collaborators', () => {
  it('creates a login without a CRM account and returns the password once', async () => {
    const response = await create(ANA)
    const body = await response.json()
    expect(response.status).toBe(201)
    expect(body.email).toBe('ana@example.com')
    expect(body.password).toHaveLength(16)
    expect(mocks.createUser.mock.calls[0][0]).toMatchObject({
      password: body.password,
      app_metadata: { platform_collaborator: true },
    })
    expect(mocks.insert).toHaveBeenCalledWith({ user_id: 'new-1', role: 'collaborator', areas: ['ads'], active: true })
  })

  it('keeps the password of someone who already uses the CRM', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists' } })
    mocks.profile = { user_id: 'old-1', account_id: 'acc', access_status: 'approved' }
    expect(await (await create(ANA)).json()).toEqual({ email: 'ana@example.com', password: null })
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

  it('asks for the name, e-mail and areas', async () => {
    expect((await create({ ...ANA, name: ' ' })).status).toBe(400)
    expect((await create({ ...ANA, email: 'ana' })).status).toBe(400)
    expect((await create({ ...ANA, areas: [] })).status).toBe(400)
    expect(mocks.createUser).not.toHaveBeenCalled()
  })
})
