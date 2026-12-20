import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const mocks = vi.hoisted(() => ({ send: vi.fn() }))
vi.mock('@/lib/contracts/notify', async (load) => ({ ...(await load<object>()), sendApprovedTemplate: mocks.send }))

import { acceptInvite, inviteInfo, parsePhone, sendInvite } from './team-invites'

let row: Record<string, unknown> | null
const updateUser = vi.fn()

/** One-row table that honours the filters used by the claim. */
function fakeDb() {
  const query = (patch?: Record<string, unknown>) => {
    let match = !!row
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((match = match && row?.[column] === value), q),
      is: (column: string, value: unknown) => ((match = match && (row?.[column] ?? null) === value), q),
      gt: (column: string, value: string) => ((match = match && String(row?.[column]) > value), q),
      run: () => {
        if (match && patch) row = { ...row, ...patch }
        return { data: match ? { ...row } : null, error: null }
      },
      maybeSingle: async () => q.run(),
      then: (resolve: (value: unknown) => void) => resolve(q.run()),
    }
    return q
  }
  return {
    auth: { admin: { updateUserById: updateUser } },
    from: () => ({
      upsert: async (value: Record<string, unknown>) => ((row = value), { error: null }),
      select: () => query(),
      update: (patch: Record<string, unknown>) => query(patch),
    }),
  } as unknown as SupabaseClient
}

const ANA = { userId: 'u1', system: 'crm' as const, phone: '+5511999000100', name: 'Ana Souza' }
const tokenOf = (link: string) => link.split('/').pop()!

beforeEach(() => {
  vi.clearAllMocks()
  process.env.ENCRYPTION_KEY = 'a'.repeat(64)
  row = null
  mocks.send.mockResolvedValue({ ok: true, detail: 'ok' })
  updateUser.mockResolvedValue({ data: { user: { email: 'ana@x.com' } }, error: null })
})

describe('team invites', () => {
  it('sends the template of the system with the link in the button', async () => {
    const result = await sendInvite(fakeDb(), 'malybo', ANA)
    expect(result.sent).toBe(true)
    expect(mocks.send.mock.calls[0][4]).toEqual({
      template: 'malybo_convite_atendimento', body: ['Ana'], button: tokenOf(result.link),
    })
    expect(row?.sent_at).toBeTruthy()
  })

  it('sends clients their own template', async () => {
    await sendInvite(fakeDb(), 'malybo', { ...ANA, system: 'client' })
    expect(mocks.send.mock.calls[0][4]).toMatchObject({ template: 'malybo_acesso_cliente', body: ['Ana'] })
  })

  it('keeps the link when Meta has not approved the template', async () => {
    mocks.send.mockResolvedValue(null)
    const result = await sendInvite(fakeDb(), 'malybo', ANA)
    expect(result.sent).toBe(false)
    expect(row?.send_error).toContain('aprovado')
    expect((await inviteInfo(fakeDb(), tokenOf(result.link))).valid).toBe(true)
  })

  it('works once, and a new link cancels the previous one', async () => {
    const db = fakeDb()
    const old = tokenOf((await sendInvite(db, 'malybo', ANA)).link)
    const token = tokenOf((await sendInvite(db, 'malybo', ANA)).link)
    expect(await acceptInvite(db, old, 'segredo-123')).toMatchObject({ status: 410 })
    expect(await acceptInvite(db, token, 'segredo-123')).toEqual({ email: 'ana@x.com' })
    expect(await acceptInvite(db, token, 'segredo-456')).toMatchObject({ status: 410 })
    expect(updateUser).toHaveBeenCalledTimes(1)
  })

  it('refuses an expired link and gives the link back when the password is refused', async () => {
    const db = fakeDb()
    const token = tokenOf((await sendInvite(db, 'malybo', ANA)).link)
    updateUser.mockResolvedValueOnce({ data: { user: null }, error: { code: 'weak_password' } })
    expect(await acceptInvite(db, token, '12345678')).toMatchObject({ status: 400 })
    expect((await inviteInfo(db, token)).valid).toBe(true)
    row = { ...row, expires_at: '2020-01-01T00:00:00.000Z' }
    expect(await acceptInvite(db, token, 'segredo-123')).toMatchObject({ status: 410 })
  })

  it('reads Brazilian and foreign phones', () => {
    expect(parsePhone('(11) 99900-0100')).toBe('+5511999000100')
    expect(parsePhone('+351 912 345 678')).toBe('+351912345678')
    expect(parsePhone('99900-0100')).toBeNull()
    expect(parsePhone(undefined)).toBeNull()
  })
})
