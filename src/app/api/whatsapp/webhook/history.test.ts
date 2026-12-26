import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  after: [] as (() => Promise<void>)[],
  queue: vi.fn(),
  process: vi.fn(),
  from: vi.fn(),
  flows: vi.fn(),
  automations: vi.fn(),
  ai: vi.fn(),
}))
vi.mock('next/server', () => ({
  after: (cb: () => Promise<void>) => h.after.push(cb),
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: h.from, rpc: h.from }) }))
vi.mock('@/lib/whatsapp/history', () => ({ queueWhatsAppHistory: h.queue, processWhatsAppHistory: h.process }))
vi.mock('@/lib/whatsapp/webhook-signature', () => ({ verifyMetaWebhookSignature: () => true }))
vi.mock('@/lib/flows/engine', () => ({ dispatchInboundToFlows: h.flows }))
vi.mock('@/lib/automations/engine', () => ({ runAutomationsForTrigger: h.automations }))
vi.mock('@/lib/ai/auto-reply', () => ({ dispatchInboundToAiReply: h.ai }))

import { POST } from './route'

// An old photo looks exactly like a new message, except for the field.
const oldPhoto = {
  entry: [{ id: 'w', changes: [{ field: 'history', value: {
    metadata: { phone_number_id: 'P', display_phone_number: '5511988880000' },
    contacts: [{ wa_id: '5511911112222', profile: { name: 'Maria' } }],
    messages: [{ id: 'm1', from: '5511911112222', timestamp: '1700000000', type: 'image', image: { id: 'F', mime_type: 'image/jpeg' } }],
  } }] }],
}
const post = () => POST(new Request('http://x', {
  method: 'POST', body: JSON.stringify(oldPhoto), headers: { 'x-hub-signature-256': 'x' },
})) as unknown as Promise<{ status: number }>

describe('WhatsApp history notice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.after.length = 0
  })

  it('is stored before the answer and never handled as a new message', async () => {
    h.queue.mockResolvedValue(1)
    expect((await post()).status).toBe(200)
    expect(h.queue).toHaveBeenCalledWith([expect.objectContaining({ kind: 'media', phoneNumberId: 'P' })])
    for (const run of h.after) await run()
    expect(h.process).toHaveBeenCalledOnce()
    for (const fn of [h.from, h.flows, h.automations, h.ai]) expect(fn).not.toHaveBeenCalled()
  })

  it('asks Meta to deliver again when it could not be stored', async () => {
    h.queue.mockRejectedValue(new Error('down'))
    expect((await post()).status).toBe(500)
    expect(h.after).toHaveLength(0)
  })
})
