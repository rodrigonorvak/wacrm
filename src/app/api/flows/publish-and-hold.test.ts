import { beforeEach, describe, expect, it, vi } from 'vitest'

// Two companies share these tables; the signed-in person belongs to "acc-a".
const h = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  rpc: vi.fn(async (..._args: unknown[]) => ({ data: 'v1', error: null })),
  denied: false,
}))

const client = vi.hoisted(() => ({
  from(table: string) {
    const filters: [string, unknown][] = []
    let patch: Record<string, unknown> | null = null
    const hit = () => {
      const found = (h.rows[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v))
      if (patch) found.forEach((r) => Object.assign(r, patch))
      return found
    }
    const q: Record<string, unknown> = {
      select: () => q,
      update: (p: Record<string, unknown>) => ((patch = p), q),
      eq: (c: string, v: unknown) => (filters.push([c, v]), q),
      maybeSingle: async () => ({ data: hit()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => ok({ data: hit(), error: null }),
    }
    return q
  },
  rpc: (...args: unknown[]) => h.rpc(...args),
}))

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => client }))
vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => {
    if (h.denied) throw new Error('forbidden')
    return { supabase: client, accountId: 'acc-a', userId: 'u-a' }
  },
  toErrorResponse: () => new Response('{}', { status: 403 }),
  serverError: () => new Response('{}', { status: 500 }),
}))

import { POST as activate } from './[id]/activate/route'
import { POST as automation } from '../conversations/[id]/automation/route'

const call = (route: typeof activate, id: string, body: unknown) =>
  route(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  })

const nodes = (flow: string, amount: number) => [
  { flow_id: flow, node_key: 's', node_type: 'start', config: { next_node_key: 'w' }, position_x: 0, position_y: 0 },
  { flow_id: flow, node_key: 'w', node_type: 'wait', config: { amount, unit: 'hours', next_node_key: 'e' }, position_x: 0, position_y: 0 },
  { flow_id: flow, node_key: 'e', node_type: 'end', config: {}, position_x: 0, position_y: 0 },
]
const flow = (id: string, account_id: string) => ({
  id, account_id, name: 'F', status: 'draft', trigger_type: 'keyword',
  trigger_config: { keywords: ['oi'] }, entry_node_id: 's', fallback_policy: {},
})

beforeEach(() => {
  h.rpc.mockClear()
  h.denied = false
  h.rows = {
    flows: [flow('fa', 'acc-a'), flow('fb', 'acc-b')],
    flow_nodes: [...nodes('fa', 2), ...nodes('fb', 2)],
    conversations: [
      { id: 'ca', account_id: 'acc-a', automation_held: false, automation_paused_until: '2099-01-01T00:00:00Z' },
      { id: 'cb', account_id: 'acc-b', automation_held: false, automation_paused_until: null },
    ],
  }
})

describe('publishing a flow', () => {
  it('publishes exactly the nodes it validated, for the caller company', async () => {
    expect((await call(activate, 'fa', { status: 'active' })).status).toBe(200)
    expect(h.rpc).toHaveBeenCalledWith(
      'publish_flow_version',
      expect.objectContaining({ p_account_id: 'acc-a', p_flow_id: 'fa', p_nodes: h.rows.flow_nodes.slice(0, 3) }),
    )
  })

  it('refuses an invalid wait', async () => {
    h.rows.flow_nodes = nodes('fa', 0)
    expect((await call(activate, 'fa', { status: 'active' })).status).toBe(422)
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('does not reach a flow of another company', async () => {
    expect((await call(activate, 'fb', { status: 'active' })).status).toBe(404)
    expect((await call(activate, 'fb', { status: 'archived' })).status).toBe(404)
    expect(h.rpc).not.toHaveBeenCalled()
    expect(h.rows.flows[1].status).toBe('draft')
  })
})

describe('taking and returning a conversation', () => {
  it('holds and resumes', async () => {
    expect(await (await call(automation, 'ca', { action: 'hold' })).json()).toMatchObject({ automation_held: true })
    expect(h.rows.conversations[0].automation_paused_until).toBeNull()
    await call(automation, 'ca', { action: 'resume' })
    expect(h.rows.conversations[0].automation_held).toBe(false)
  })

  it('does not reach a conversation of another company', async () => {
    expect((await call(automation, 'cb', { action: 'hold' })).status).toBe(404)
    expect(h.rows.conversations[1].automation_held).toBe(false)
  })

  it('rejects unknown actions and people without permission', async () => {
    expect((await call(automation, 'ca', { action: 'x' })).status).toBe(400)
    h.denied = true
    expect((await call(automation, 'ca', { action: 'hold' })).status).toBe(403)
    expect(h.rows.conversations[0].automation_held).toBe(false)
  })
})
