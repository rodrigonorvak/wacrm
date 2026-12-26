import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>

// A tiny in-memory Supabase: enough filters for this path, real state.
const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  rpc: vi.fn(async () => ({ data: 1, error: null })),
  after: [] as (() => Promise<void>)[],
  onAgentReplied: vi.fn(),
  onCustomerReplied: vi.fn(),
  runAutomationsForTrigger: vi.fn(),
  dispatchInboundToFlows: vi.fn(),
  dispatchInboundToAiReply: vi.fn(),
  getMediaUrl: vi.fn(),
}))

vi.mock('next/server', () => ({
  after: (cb: () => Promise<void>) => h.after.push(cb),
  NextResponse: { json: (body: unknown, init?: unknown) => ({ body, init }) },
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: h.rpc,
    storage: {},
    from(table: string) {
      const rows = (h.db[table] ??= [])
      const filters: ((r: Row) => boolean)[] = []
      let run = (): { data: unknown; error: null; count?: number } => {
        const data = rows.filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r }))
        return { data, error: null, count: data.length }
      }
      const single = async () => {
        const { data } = run()
        return { data: (data as Row[])[0] ?? null, error: null }
      }
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        eq: (c: string, v: unknown) => {
          filters.push((r) =>
            c === 'conversations.account_id'
              ? h.db.conversations.find((x) => x.id === r.conversation_id)?.account_id === v
              : r[c] === v,
          )
          return q
        },
        gt: (c: string, v: string) => (filters.push((r) => String(r[c]) > v), q),
        like: (c: string, v: string) => (filters.push((r) => String(r[c]).endsWith(v.slice(1))), q),
        maybeSingle: single,
        single,
        insert: (row: Row) => {
          const saved = { id: `${table}-${rows.length + 1}`, ...row }
          rows.push(saved)
          run = () => ({ data: [saved], error: null })
          return q
        },
        upsert: (row: Row) => {
          const replay = rows.some(
            (r) => r.conversation_id === row.conversation_id && r.message_id === row.message_id,
          )
          const saved = { id: `${table}-${rows.length + 1}`, ...row }
          if (!replay) rows.push(saved)
          run = () => ({ data: replay ? [] : [saved], error: null })
          return q
        },
        update: (patch: Row) => {
          run = () => {
            rows.filter((r) => filters.every((f) => f(r))).forEach((r) => Object.assign(r, patch))
            return { data: null, error: null }
          }
          return q
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => v,
  encrypt: (v: string) => v,
  isLegacyFormat: () => false,
}))
vi.mock('@/lib/whatsapp/webhook-signature', () => ({ verifyMetaWebhookSignature: () => true }))
vi.mock('@/lib/whatsapp/platform-app', () => ({
  loadPlatformAppSecrets: async () => [],
  matchesPlatformVerifyToken: async () => false,
}))
vi.mock('@/lib/whatsapp/meta-api', () => ({ getMediaUrl: h.getMediaUrl, downloadMedia: vi.fn() }))
vi.mock('@/lib/whatsapp/mirror-inbound-media', () => ({ mirrorInboundMedia: async () => null }))
vi.mock('@/lib/whatsapp/template-webhook', () => ({
  isTemplateWebhookField: () => false,
  handleTemplateWebhookChange: vi.fn(),
}))
vi.mock('@/lib/automations/engine', () => ({ runAutomationsForTrigger: h.runAutomationsForTrigger }))
vi.mock('@/lib/automations/lead-silence', () => ({
  onAgentReplied: h.onAgentReplied,
  onCustomerReplied: h.onCustomerReplied,
}))
vi.mock('@/lib/flows/engine', () => ({ dispatchInboundToFlows: h.dispatchInboundToFlows }))
vi.mock('@/lib/ai/auto-reply', () => ({ dispatchInboundToAiReply: h.dispatchInboundToAiReply }))
vi.mock('@/lib/webhooks/deliver', () => ({ dispatchWebhookEvent: vi.fn() }))
vi.mock('@/lib/integrations/lead-origins', () => ({ recordLeadOrigin: vi.fn() }))
vi.mock('@/lib/integrations/ad-lead-labels', () => ({ ensureAdLeadLabels: vi.fn() }))

import { POST } from './route'

const TEXT = {
  id: 'wamid.PHONE1',
  from: '5511900000000',
  to: '5511988887777',
  timestamp: '1800000000',
  type: 'text',
  text: { body: 'Amanhã às 10h' },
}

async function deliver(echo: Row) {
  const body = {
    entry: [{
      id: 'waba',
      changes: [{
        field: 'smb_message_echoes',
        value: { metadata: { phone_number_id: 'pn-1' }, message_echoes: [echo] },
      }],
    }],
  }
  await POST({
    text: async () => JSON.stringify(body),
    headers: { get: () => 'sha256=stub' },
  } as unknown as Request)
  for (const cb of h.after.splice(0)) await cb()
}

beforeEach(() => {
  vi.clearAllMocks()
  h.after.length = 0
  h.getMediaUrl.mockResolvedValue({ url: 'https://meta', mimeType: 'image/jpeg', fileSize: 1 })
  h.db = {
    whatsapp_config: [{ phone_number_id: 'pn-1', account_id: 'acc', user_id: 'owner', access_token: 't' }],
    contacts: [{ id: 'c1', account_id: 'acc', phone: '5511988887777', name: 'Enio' }],
    conversations: [{ id: 'v1', account_id: 'acc', contact_id: 'c1', channel: 'whatsapp', unread_count: 2 }],
    messages: [],
    flow_runs: [{ id: 'f1', account_id: 'acc', contact_id: 'c1', status: 'active' }],
  }
})

describe('messages sent from the phone app', () => {
  it('stores it as a team reply, at the time it was sent', async () => {
    await deliver(TEXT)
    expect(h.db.messages).toHaveLength(1)
    expect(h.db.messages[0]).toMatchObject({
      conversation_id: 'v1',
      sender_type: 'agent',
      sent_from_phone: true,
      content_text: 'Amanhã às 10h',
      created_at: new Date(1800000000_000).toISOString(),
    })
    expect(h.db.conversations[0]).toMatchObject({ last_message_text: 'Amanhã às 10h', unread_count: 0 })
    expect(h.db.contacts[0].name).toBe('Enio')
  })

  it('counts as the team stepping in, without reacting as if the lead wrote', async () => {
    await deliver(TEXT)
    expect(h.onAgentReplied).toHaveBeenCalledWith(expect.anything(), 'acc', 'c1')
    expect(h.rpc).toHaveBeenCalledWith('pause_conversation_automation', {
      p_account_id: 'acc',
      p_conversation_id: 'v1',
    })
    expect(h.rpc).toHaveBeenCalledWith('automation_move_deal_on_crm_reply', {
      p_account_id: 'acc',
      p_conversation_id: 'v1',
      p_actor_user_id: null,
    })
    expect(h.onCustomerReplied).not.toHaveBeenCalled()
    expect(h.runAutomationsForTrigger).not.toHaveBeenCalled()
    expect(h.dispatchInboundToFlows).not.toHaveBeenCalled()
    expect(h.dispatchInboundToAiReply).not.toHaveBeenCalled()
  })

  it('ignores a repeated notice', async () => {
    await deliver(TEXT)
    await deliver(TEXT)
    expect(h.db.messages).toHaveLength(1)
    expect(h.onAgentReplied).toHaveBeenCalledTimes(1)
  })

  it('keeps the thread unread when the lead already wrote after it', async () => {
    h.db.messages.push({
      id: 'm0', conversation_id: 'v1', sender_type: 'customer', message_id: 'wamid.L',
      created_at: new Date(1800000060_000).toISOString(),
    })
    await deliver(TEXT)
    expect(h.db.messages).toHaveLength(2)
    expect(h.db.conversations[0].unread_count).toBe(2)
    expect(h.onAgentReplied).not.toHaveBeenCalled()
  })

  it('opens the contact and the thread when the team writes first', async () => {
    h.db.contacts = []
    h.db.conversations = []
    await deliver(TEXT)
    expect(h.db.contacts[0]).toMatchObject({ phone: '5511988887777', name: '5511988887777' })
    expect(h.db.messages).toHaveLength(1)
    expect(h.runAutomationsForTrigger).not.toHaveBeenCalled()
  })

  it('stores photos with their caption', async () => {
    await deliver({ ...TEXT, type: 'image', text: undefined, image: { id: 'img', mime_type: 'image/jpeg', caption: 'Veja' } })
    expect(h.db.messages[0]).toMatchObject({
      content_type: 'image', content_text: 'Veja', media_url: '/api/whatsapp/media/img',
    })
  })

  it('mirrors an edit and a delete, including the inbox preview', async () => {
    await deliver(TEXT)
    await deliver({ ...TEXT, id: 'w2', type: 'edit', edit: { original_message_id: TEXT.id, message: { type: 'text', text: { body: 'Amanhã às 15h' } } } })
    expect(h.db.messages[0].content_text).toBe('Amanhã às 15h')
    expect(h.db.conversations[0].last_message_text).toBe('Amanhã às 15h')
    await deliver({ ...TEXT, id: 'w3', type: 'revoke', revoke: { original_message_id: TEXT.id } })
    expect(h.db.messages).toHaveLength(1)
    expect(h.db.messages[0].content_text).toBe('Mensagem apagada')
    expect(h.db.conversations[0].last_message_text).toBe('Mensagem apagada')
  })

  it('does not touch a message from another account', async () => {
    h.db.conversations.push({ id: 'other', account_id: 'acc2' })
    h.db.messages.push({ id: 'x', conversation_id: 'other', sender_type: 'agent', message_id: 'wamid.X', content_text: 'oi' })
    await deliver({ ...TEXT, type: 'revoke', revoke: { original_message_id: 'wamid.X' } })
    expect(h.db.messages[0].content_text).toBe('oi')
  })

  it('skips a message with no destination number', async () => {
    await deliver({ ...TEXT, to: undefined })
    expect(h.db.messages).toHaveLength(0)
  })
})
