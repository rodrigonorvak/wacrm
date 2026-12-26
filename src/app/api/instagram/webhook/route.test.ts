import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ queue: vi.fn(), process: vi.fn(), after: vi.fn(), token: vi.fn() }))
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: mocks.after }))
vi.mock('@/lib/instagram/process', () => ({ queueInstagramEvents: mocks.queue, processInstagramEvents: mocks.process }))
vi.mock('@/lib/whatsapp/platform-app', () => ({
  loadPlatformAppSecrets: async () => ['secret'],
  matchesPlatformVerifyToken: mocks.token,
}))

import { GET, POST } from './route'

const url = 'https://crm.test/api/instagram/webhook'
const body = JSON.stringify({
  object: 'instagram',
  entry: [{ id: 'page', messaging: [{ sender: { id: 'p' }, recipient: { id: 'page' }, message: { mid: 'a', text: 'oi' } }] }],
})
const post = (raw: string, secret = 'secret') =>
  POST(new Request(url, {
    method: 'POST',
    body: raw,
    headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` },
  }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.queue.mockResolvedValue(1)
})

describe('Instagram webhook', () => {
  it('stores signed notices before answering', async () => {
    expect((await post(body)).status).toBe(200)
    expect(mocks.queue).toHaveBeenCalledWith([expect.objectContaining({ key: 'message:a' })])
    expect(mocks.after).toHaveBeenCalledOnce()
  })

  it('refuses a wrong or missing signature', async () => {
    expect((await post(body, 'other')).status).toBe(401)
    expect((await POST(new Request(url, { method: 'POST', body }))).status).toBe(401)
    expect(mocks.queue).not.toHaveBeenCalled()
  })

  it('asks Meta to send again when it could not store', async () => {
    mocks.queue.mockRejectedValue(new Error('database'))
    expect((await post(body)).status).toBe(500)
  })

  it('only confirms the address with the right token', async () => {
    const check = () => GET(new Request(`${url}?hub.mode=subscribe&hub.verify_token=t&hub.challenge=123`))
    mocks.token.mockResolvedValue(false)
    expect((await check()).status).toBe(403)
    mocks.token.mockResolvedValue(true)
    expect(await (await check()).text()).toBe('123')
  })
})
