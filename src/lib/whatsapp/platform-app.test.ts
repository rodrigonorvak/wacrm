import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: vi.fn() }))

import { findSignupPhoneNumber, routeNumberWebhook } from './platform-app'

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

describe('routeNumberWebhook', () => {
  const app = { api_version: 'v25.0', webhook_verify_token: 'verify' }

  it('overrides the callback of the number only', async () => {
    reply({ success: true })
    await routeNumberWebhook(app, '123', 'token', 'https://crm.test')
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('https://graph.facebook.com/v25.0/123')
    expect(JSON.parse(String(init?.body))).toEqual({
      webhook_configuration: {
        override_callback_uri: 'https://crm.test/api/whatsapp/webhook',
        verify_token: 'verify',
      },
    })
  })

  it('reports when Meta refuses it', async () => {
    reply({ error: { message: 'recusado' } }, false)
    await expect(routeNumberWebhook(app, '123', 'token', 'https://crm.test')).rejects.toThrow('recusado')
  })
})
