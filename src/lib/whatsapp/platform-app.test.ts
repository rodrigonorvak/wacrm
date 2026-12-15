import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: vi.fn() }))

import { findSignupPhoneNumber } from './platform-app'

const reply = (data: unknown, ok = true) =>
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 400, json: async () => data })))
const find = (coexistence: boolean) =>
  findSignupPhoneNumber({ api_version: 'v25.0' }, 'waba', 'token', coexistence)

afterEach(() => vi.unstubAllGlobals())

describe('findSignupPhoneNumber', () => {
  it('uses the only number of the account', async () => {
    reply({ data: [{ id: '1' }] })
    await expect(find(true)).resolves.toBe('1')
  })

  it('prefers the number used in the phone app in coexistence', async () => {
    reply({ data: [{ id: '1', is_on_biz_app: false }, { id: '2', is_on_biz_app: true }] })
    await expect(find(true)).resolves.toBe('2')
  })

  it('never guesses between several numbers', async () => {
    reply({ data: [{ id: '1' }, { id: '2' }] })
    await expect(find(false)).rejects.toThrow('mais de um número')
  })

  it('reports an account without numbers and Meta errors', async () => {
    reply({ data: [] })
    await expect(find(true)).rejects.toThrow('nenhum número')
    reply({ error: { message: 'sem permissão' } }, false)
    await expect(find(true)).rejects.toThrow('sem permissão')
  })
})
