import { beforeEach, describe, expect, it, vi } from 'vitest'

// Runs the real engine over an in-memory database, so the checks are about
// what the customer receives and where the run ends up.
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  sent: [] as string[],
  onSend: null as null | (() => void),
  failTable: null as string | null,
}))

vi.mock('./admin-client', () => {
  const from = (table: string) => {
    const rows = (h.db[table] ??= [])
    const filters: ((r: Row) => boolean)[] = []
    let patch: Row | null = null
    let inserted: Row | null = null
    let first = false
    const run = () => {
      if (h.failTable === table) return { data: null, error: { message: 'db down' }, count: null }
      if (inserted) return { data: [{ ...inserted }], error: null, count: 1 }
      let hit = rows.filter((r) => filters.every((f) => f(r)))
      if (patch) hit.forEach((r) => Object.assign(r, patch))
      if (first) hit = hit.slice(0, 1)
      return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length }
    }
    const one = async () => {
      const r = run()
      return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error }
    }
    const q: Record<string, unknown> = {
      select: () => q,
      order: () => q,
      limit: () => ((first = true), q),
      filter: (c: string, _o: string, v: unknown) =>
        (filters.push((r) => (r.payload as Row)?.[c.split('->>')[1]] === v), q),
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
      not: (c: string, _o: string, v: unknown) => (filters.push((r) => (r[c] ?? null) !== v), q),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
      update: (p: Row) => ((patch = p), q),
      insert: (row: Row) => {
        inserted = { id: `${table}-${rows.length + 1}`, vars: {}, reprompt_count: 0, wait_count: 0, ...row }
        rows.push(inserted)
        return q
      },
      maybeSingle: one,
      single: one,
      then: (ok: (v: unknown) => unknown) => ok(run()),
    }
    return q
  }
  return {
    supabaseAdmin: () => ({
      from,
      rpc: async (name: string, a: Row) => {
        if (name === 'schedule_flow_wait') {
          const run = h.db.flow_runs.find((r) => r.id === a.p_run_id)!
          if (run.status !== 'active' || run.current_node_key !== a.p_expected_key) {
            return { data: false, error: null }
          }
          Object.assign(run, {
            current_node_key: a.p_node_key,
            resume_at: a.p_run_at,
            wait_count: (run.wait_count as number) + 1,
          })
          h.db.flow_jobs.push({
            id: `job-${h.db.flow_jobs.length + 1}`, flow_run_id: run.id, node_key: a.p_node_key,
            run_at: a.p_run_at, status: 'pending', attempts: 0,
          })
          return { data: true, error: null }
        }
        if (name === 'claim_flow_jobs') {
          const due = h.db.flow_jobs.filter(
            (j) => j.status === 'pending' && new Date(j.run_at as string).getTime() <= Date.now(),
          )
          due.forEach((j) => Object.assign(j, { status: 'running', attempts: (j.attempts as number) + 1 }))
          return { data: due.map((j) => ({ ...j })), error: null }
        }
        return { data: null, error: null }
      },
    }),
  }
})

vi.mock('./meta-send', () => {
  const send = async (a: { text?: string; bodyText?: string }) => {
    h.sent.push(a.text ?? a.bodyText ?? '')
    h.onSend?.()
    return { whatsapp_message_id: `wamid.${h.sent.length}` }
  }
  return {
    engineSendText: send,
    engineSendMedia: send,
    engineSendInteractiveButtons: send,
    engineSendInteractiveList: send,
  }
})

import { supabaseAdmin } from './admin-client'
import { dispatchCommentToFlows, dispatchInboundToFlows } from './engine'
import { processDueFlowJobs, sweepStaleRuns } from './jobs'

const HOUR = 3_600_000
const node = (node_key: string, node_type: string, config: Row = {}) => ({ node_key, node_type, config })
const version = (id: string, after = 'depois') => ({
  id,
  trigger_type: 'keyword',
  trigger_config: { keywords: ['oi'] },
  entry_node_id: 'start',
  fallback_policy: { on_timeout_hours: 24 },
  nodes: [
    node('start', 'start', { next_node_key: 'm1' }),
    node('m1', 'send_message', { text: 'antes', next_node_key: 'w' }),
    node('w', 'wait', { amount: 1, unit: 'hours', next_node_key: 'm2' }),
    node('m2', 'send_message', { text: after, next_node_key: 'end' }),
    node('end', 'end'),
  ],
})

let n = 0
const say = (text: string, conversationId = 'v1') => {
  h.db.messages.push({
    conversation_id: conversationId, sender_type: 'customer', created_at: new Date().toISOString(),
  })
  return dispatchInboundToFlows({
    accountId: 'acc', userId: 'u', contactId: 'c1', conversationId,
    message: { kind: 'text', text, meta_message_id: `m${++n}` },
    isFirstInboundMessage: false,
  })
}
const run = () => h.db.flow_runs[0]
const tick = () => processDueFlowJobs(supabaseAdmin())

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z') })
  h.sent.length = 0
  h.onSend = null
  h.failTable = null
  h.db = {
    conversations: [{ id: 'v1', account_id: 'acc', automation_held: false, automation_paused_until: null }],
    flows: [{
      id: 'f1', account_id: 'acc', user_id: 'u', status: 'active', published_version_id: 'ver1',
      trigger_type: 'keyword', trigger_config: { keywords: ['rascunho'] }, entry_node_id: 'start',
    }],
    flow_versions: [version('ver1')],
    flow_nodes: [], flow_runs: [], flow_run_events: [], flow_jobs: [], messages: [],
  }
})

describe('timed wait', () => {
  it('parks, stays quiet while waiting, and continues once', async () => {
    expect((await say('oi')).consumed).toBe(true)
    expect(h.sent).toEqual(['antes'])

    expect(await say('obrigado')).toMatchObject({ consumed: false })
    expect(await tick()).toMatchObject({ resumed: 0 })

    vi.advanceTimersByTime(HOUR)
    expect(await tick()).toMatchObject({ resumed: 1 })
    expect(await tick()).toMatchObject({ resumed: 0 })
    expect(h.sent).toEqual(['antes', 'depois'])
    expect(run().status).toBe('completed')
  })

  it('starts over when the person asks for the same flow again', async () => {
    await say('oi')
    await say('oi')
    expect(h.db.flow_runs.map((r) => [r.status, r.end_reason])).toEqual([['completed', 'restarted'], ['active', undefined]])
    vi.advanceTimersByTime(HOUR)
    await tick()
    expect(h.sent).toEqual(['antes', 'antes', 'depois'])
  })

  it('does not send after the 24h window closed', async () => {
    h.db.flow_versions[0].nodes = version('x').nodes.map((x) =>
      x.node_key === 'w' ? { ...x, config: { ...x.config, amount: 2, unit: 'days' } } : x)
    await say('oi')
    vi.advanceTimersByTime(48 * HOUR)
    await tick()
    expect(h.sent).toEqual(['antes'])
    expect(run()).toMatchObject({ status: 'failed', end_reason: 'reply_window_closed' })
  })

  it('retries when the database fails before anything is sent', async () => {
    await say('oi')
    vi.advanceTimersByTime(HOUR)
    h.failTable = 'flow_versions'
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await tick()).toMatchObject({ failed: 1 })
    expect(run()).toMatchObject({ status: 'active', current_node_key: 'w' })
    expect(run().resume_at).toBeTruthy()

    h.failTable = null
    Object.assign(h.db.flow_jobs[0], { status: 'pending' })
    await tick()
    expect(h.sent).toEqual(['antes', 'depois'])
  })

  it('never resends when a worker died after taking the run', async () => {
    await say('oi')
    vi.advanceTimersByTime(HOUR)
    run().resume_at = null
    await tick()
    expect(h.sent).toEqual(['antes'])
    expect(run()).toMatchObject({ status: 'failed', end_reason: 'interrupted' })
  })

  it('is not swept as abandoned', async () => {
    await say('oi')
    run().last_advanced_at = new Date(Date.now() - 100 * HOUR).toISOString()
    expect(await sweepStaleRuns(supabaseAdmin())).toBe(0)
    run().resume_at = null
    expect(await sweepStaleRuns(supabaseAdmin())).toBe(1)
  })
})

describe('published version', () => {
  it('keeps people on the version they started, and new ones on the latest', async () => {
    await say('oi')
    h.db.flow_versions.push(version('ver2', 'texto novo'))
    h.db.flows[0].published_version_id = 'ver2'
    vi.advanceTimersByTime(HOUR)
    await tick()
    expect(h.sent).toEqual(['antes', 'depois'])

    await say('oi')
    expect(h.db.flow_runs[1].version_id).toBe('ver2')
  })

  it('ignores a trigger that is only in the draft', async () => {
    expect(await say('rascunho')).toMatchObject({ consumed: false })
    expect(h.db.flow_runs).toHaveLength(0)
  })
})

describe('a person is answering', () => {
  it.each([
    ['held', { automation_held: true }],
    ['paused', { automation_paused_until: '2026-12-26T12:30:00Z' }],
  ])('starts nothing while %s', async (_label, patch) => {
    Object.assign(h.db.conversations[0], patch)
    expect(await say('oi')).toEqual({ consumed: false, outcome: 'human_in_charge' })
    expect(h.sent).toEqual([])
  })

  it('works again when the pause is over', async () => {
    h.db.conversations[0].automation_paused_until = '2026-12-26T12:30:00Z'
    vi.advanceTimersByTime(31 * 60_000)
    expect((await say('oi')).consumed).toBe(true)
  })

  it('stops a chain that is still sending', async () => {
    h.db.flow_versions[0].nodes = [
      node('start', 'send_message', { text: 'um', next_node_key: 'dois' }),
      node('dois', 'send_message', { text: 'dois', next_node_key: 'end' }),
      node('end', 'end'),
    ]
    h.onSend = () => (run().status = 'paused_by_agent')
    await say('oi')
    expect(h.sent).toEqual(['um'])
    expect(run().status).toBe('paused_by_agent')
  })
})

describe('a comment after a manual answer', () => {
  const beforeSend = vi.fn(async () => {})
  const comment = () => {
    Object.assign(h.db.flows[0], { channel: 'instagram' })
    Object.assign(h.db.flow_versions[0], {
      trigger_type: 'instagram_comment',
      trigger_config: { posts: 'any', words: 'chosen', keywords: ['prompt'] },
    })
    return dispatchCommentToFlows({
      accountId: 'acc', userId: 'u', comment: { id: 'c1', text: 'prompt', mediaIds: ['p1'] },
      openConversation: async () => ({ contactId: 'c1', conversationId: 'v1' }),
      beforeSend,
    })
  }
  beforeEach(() => beforeSend.mockClear())

  it('starts the flow and ends the short pause', async () => {
    h.db.conversations[0].automation_paused_until = '2026-12-26T12:30:00Z'
    await comment()
    expect(beforeSend).toHaveBeenCalledOnce()
    expect(h.db.flow_runs).toHaveLength(1)
    expect(h.db.conversations[0].automation_paused_until).toBeNull()
  })

  const openRun = (patch: Row = {}) => h.db.flow_runs.push({
    id: 'old', account_id: 'acc', contact_id: 'c1', flow_id: 'f1', conversation_id: 'v1', status: 'active',
    current_node_key: 'm1', block_state: null, last_advanced_at: '2026-12-25T19:40:00Z', ...patch,
  })

  it('starts from the top when the last flow was left waiting', async () => {
    openRun()
    await comment()
    expect(h.db.flow_runs[0]).toMatchObject({ status: 'completed', end_reason: 'restarted' })
    expect(h.db.flow_runs).toHaveLength(2)
    expect(beforeSend).toHaveBeenCalledOnce()
  })

  it('comes back later while a message is still going out', async () => {
    openRun({ block_state: 'sending:0', last_advanced_at: new Date().toISOString() })
    await expect(comment()).rejects.toThrow('flow_busy')
    expect(h.db.flow_runs[0].status).toBe('active')
    expect(beforeSend).not.toHaveBeenCalled()
  })

  it('does not end a flow of another conversation', async () => {
    openRun({ conversation_id: 'v2' })
    await comment()
    expect(h.db.flow_runs).toMatchObject([{ status: 'active' }])
  })

  it('stays out when the team set the conversation aside', async () => {
    h.db.conversations[0].automation_held = true
    await comment()
    expect(beforeSend).not.toHaveBeenCalled()
    expect(h.db.flow_runs).toHaveLength(0)
  })
})
