import crypto from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { readMetaCallback, readSignedRequest } from './meta-data-requests'

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => { throw new Error('no database here') } }))

function sign(data: unknown, secret = 'segredo') {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url')
  return `${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}.${payload}`
}
const good = { algorithm: 'HMAC-SHA256', issued_at: 1, user_id: '123' }
const post = (body: string) => new Request('https://crm.test/x', { method: 'POST', body })

describe('signed request', () => {
  it('accepts any of our apps and nobody else', () => {
    expect(readSignedRequest(sign(good), ['outro', 'segredo'])).toEqual({ userId: '123' })
    expect(readSignedRequest(sign({ ...good, user_id: 123 }), ['segredo'])).toEqual({ userId: '123' })
    expect(readSignedRequest(sign(good, 'falso'), ['segredo'])).toBeNull()
    expect(readSignedRequest(sign(good), [])).toBeNull()
  })

  it('refuses a payload changed after signing', () => {
    const [signature] = sign(good).split('.')
    const other = Buffer.from(JSON.stringify({ ...good, user_id: '999' })).toString('base64url')
    expect(readSignedRequest(`${signature}.${other}`, ['segredo'])).toBeNull()
  })

  it('refuses what is incomplete', () => {
    for (const text of ['', '.', 'a', 'a.b', `${sign(good)}.x`]) expect(readSignedRequest(text, ['segredo'])).toBeNull()
    for (const data of [null, {}, { ...good, algorithm: 'none' }, { ...good, user_id: undefined }, { ...good, user_id: '1 or 1' }]) {
      expect(readSignedRequest(sign(data), ['segredo'])).toBeNull()
    }
  })

  it('reads the form Meta posts and ignores the rest', async () => {
    const secrets = vi.fn(async () => ['segredo'])
    const signed = sign(good)
    expect(await readMetaCallback(post(new URLSearchParams({ signed_request: signed }).toString()), secrets))
      .toEqual({ signed, userId: '123' })
    secrets.mockClear()
    expect(await readMetaCallback(post('{}'), secrets)).toBeNull()
    expect(await readMetaCallback(post(`signed_request=${'a'.repeat(40_000)}`), secrets)).toBeNull()
    expect(secrets).not.toHaveBeenCalled()
  })
})
