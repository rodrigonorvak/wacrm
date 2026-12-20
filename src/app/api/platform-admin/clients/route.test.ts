import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  getUserById: vi.fn(),
  rpc: vi.fn(),
  invite: vi.fn(),
  deleted: vi.fn(),
  rows: {} as Record<string, unknown>,
  role: 'super_admin',
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: async () => ({ role: mocks.role, userId: 'owner', areas: ['users', 'flows'] }),
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    auth: {
      admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser, getUserById: mocks.getUserById },
    },
    rpc: mocks.rpc,
    from: (table: string) => ({
      select: () => ({
        eq: (_column: string, value: string) => ({
          maybeSingle: async () => ({
            data: value === 'owner' ? { account_id: 'malybo' } : (mocks.rows[table] ?? null),
            error: null,
          }),
        }),
      }),
      delete: () => ({
        eq: (_column: string, id: string) => ({
          eq: async (_owner: string, owner: string) => (mocks.deleted(table, id, owner), { error: null }),
        }),
      }),
    }),
  }),
}))
vi.mock('@/lib/team-invites', async (load) => ({ ...(await load<object>()), sendInvite: mocks.invite }))

import { PATCH } from './[id]/route'
import { POST } from './route'

const ID = '11111111-1111-4111-8111-111111111111'
const request = (body: object) => new Request('http://crm.test/r', { method: 'POST', body: JSON.stringify(body) })
const create = (body: object) => POST(request(body))
const resend = (body: object) => PATCH(request(body), { params: Promise.resolve({ id: ID }) })
const BIA = { name: 'Bia Lima', company: 'Loja da Bia', email: 'Bia@Example.com', phone: '(11) 99900-0100' }
const INVITE = { link: 'https://crm.test/convite/x', sent: true, detail: 'ok' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.role = 'super_admin'
  mocks.rows = { account_creation_requests: { id: 'req-1', account_id: 'acc-1' } }
  mocks.createUser.mockResolvedValue({ data: { user: { id: 'new-1' } }, error: null })
  mocks.deleteUser.mockResolvedValue({ error: null })
  mocks.rpc.mockResolvedValue({ data: true, error: null })
  mocks.invite.mockResolvedValue(INVITE)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('POST /api/platform-admin/clients', () => {
  it('creates the company already approved and sends the invite, never the password', async () => {
    const response = await create(BIA)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ id: 'new-1', email: 'bia@example.com', invite: INVITE })
    expect(mocks.createUser.mock.calls[0][0]).toMatchObject({
      email: 'bia@example.com',
      user_metadata: { full_name: 'Bia Lima', company: 'Loja da Bia', phone: '+5511999000100' },
    })
    // Without app_metadata the client gets a company of their own, not a seat in ours.
    expect(mocks.createUser.mock.calls[0][0].app_metadata).toBeUndefined()
    expect(mocks.rpc).toHaveBeenCalledWith('approve_account_creation_request', { p_request_id: 'req-1', p_decided_by: 'owner' })
    expect(mocks.invite).toHaveBeenCalledWith(expect.anything(), 'malybo', {
      userId: 'new-1', system: 'client', phone: '+5511999000100', name: 'Bia Lima',
    })
  })

  it('leaves an existing login alone', async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists' } })
    expect((await create(BIA)).status).toBe(409)
    expect(mocks.invite).not.toHaveBeenCalled()
    expect(mocks.deleteUser).not.toHaveBeenCalled()
  })

  it('undoes the company and the login when something fails', async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null })
    expect((await create(BIA)).status).toBe(500)
    expect(mocks.deleted).toHaveBeenCalledWith('accounts', 'acc-1', 'new-1')
    expect(mocks.deleteUser).toHaveBeenCalledWith('new-1')
    expect(mocks.invite).not.toHaveBeenCalled()
  })

  it('asks for every field and refuses collaborators', async () => {
    for (const key of ['name', 'company', 'email', 'phone']) {
      expect((await create({ ...BIA, [key]: ' ' })).status).toBe(400)
    }
    mocks.role = 'collaborator'
    expect((await create(BIA)).status).toBe(403)
    expect(mocks.createUser).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/platform-admin/clients/[id]', () => {
  beforeEach(() => {
    mocks.rows = {
      team_invites: { system: 'client', used_at: null },
      profiles: { full_name: 'Bia Lima', email: 'bia@example.com' },
    }
    mocks.getUserById.mockResolvedValue({ data: { user: { id: ID, last_sign_in_at: null } } })
  })

  it('sends a new link, even to another number', async () => {
    expect((await resend({ phone: '(11) 99900-0200' })).status).toBe(200)
    expect(mocks.invite.mock.calls[0][2]).toMatchObject({ system: 'client', phone: '+5511999000200' })
  })

  it('never resets the password of who already got in', async () => {
    mocks.getUserById.mockResolvedValue({ data: { user: { id: ID, last_sign_in_at: '2026-12-01T10:00:00Z' } } })
    expect((await resend({ phone: '(11) 99900-0100' })).status).toBe(409)
    mocks.rows.team_invites = { system: 'crm', used_at: null }
    expect((await resend({ phone: '(11) 99900-0100' })).status).toBe(404)
    expect(mocks.invite).not.toHaveBeenCalled()
  })
})
