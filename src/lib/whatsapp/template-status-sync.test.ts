import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

vi.mock('./encryption', () => ({ decrypt: (value: string) => value }))

import { refreshTemplateStatuses, refreshWaitingTemplates } from './template-status-sync'

type Row = Record<string, unknown>

/** In-memory tables with just the filters the module uses. */
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: ((row: Row) => boolean)[] = []
      let patch: Row | null = null
      const run = () => {
        const rows = tables[table].filter((row) => filters.every((f) => f(row)))
        if (patch) rows.forEach((row) => Object.assign(row, patch))
        return { data: rows.map((row) => ({ ...row })), error: null }
      }
      const query = {
        select: () => query,
        update: (value: Row) => ((patch = value), query),
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), query),
        in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), query),
        not: (c: string) => (filters.push((r) => r[c] != null), query),
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
      }
      return query
    },
  } as unknown as SupabaseClient
}

const fetchMock = vi.fn()
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const template = (id: string, account: string, status = 'PENDING'): Row => ({
  id: `row-${id}`, account_id: account, meta_template_id: id, status, body_text: 'texto',
})
const config = (account: string): Row => ({
  account_id: account, waba_id: `waba-${account}`, access_token: 'token',
})

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('template status sync', () => {
  it('updates only changed rows, across pages, leaving content alone', async () => {
    const rows = [template('1', 'a'), template('2', 'a'), template('3', 'a')]
    fetchMock
      .mockResolvedValueOnce(reply({
        data: [{ id: '1', status: 'APPROVED', rejected_reason: 'NONE' }],
        paging: { next: 'https://graph.facebook.com/next' },
      }))
      .mockResolvedValueOnce(reply({
        data: [
          { id: '2', status: 'REJECTED', rejected_reason: 'INVALID_FORMAT' },
          { id: '3', status: 'PENDING' },
        ],
      }))
    const db = fakeDb({ message_templates: rows, whatsapp_config: [config('a')] })
    expect(await refreshTemplateStatuses(db, 'a')).toBe(2)
    expect(rows.map((r) => r.status)).toEqual(['APPROVED', 'REJECTED', 'PENDING'])
    expect(rows[0]).toMatchObject({ rejection_reason: null, body_text: 'texto' })
    expect(rows[1].rejection_reason).toBe('INVALID_FORMAT')
  })

  it('sends back to draft what the connected account does not have', async () => {
    const recent = new Date().toISOString()
    const rows: Row[] = [
      { ...template('1', 'a', 'APPROVED'), name: 'antigo', language: 'pt_BR' },
      { ...template('2', 'a', 'APPROVED'), name: 'reenviado', language: 'pt_BR' },
      { ...template('3', 'a'), name: 'novo', language: 'pt_BR', last_submitted_at: recent },
    ]
    fetchMock.mockResolvedValueOnce(reply({
      data: [{ id: '20', name: 'reenviado', language: 'pt_BR', status: 'PENDING' }],
    }))
    const db = fakeDb({ message_templates: rows, whatsapp_config: [config('a')] })
    expect(await refreshTemplateStatuses(db, 'a')).toBe(2)
    expect(rows[0]).toMatchObject({ status: 'DRAFT', meta_template_id: null, body_text: 'texto' })
    expect(rows[0].submission_error).toContain('não existe na conta')
    expect(rows[1]).toMatchObject({ status: 'PENDING', meta_template_id: '20' })
    expect(rows[2]).toMatchObject({ status: 'PENDING', meta_template_id: '3' })
  })

  it('keeps statuses when Meta returns an error', async () => {
    const rows = [template('1', 'a')]
    fetchMock.mockResolvedValueOnce(reply({ error: { message: 'token expired' } }, 401))
    const db = fakeDb({ message_templates: rows, whatsapp_config: [config('a')] })
    await expect(refreshTemplateStatuses(db, 'a')).rejects.toThrow('token expired')
    expect(rows[0].status).toBe('PENDING')
  })

  it('does not call Meta when nothing is waiting', async () => {
    const db = fakeDb({
      message_templates: [template('1', 'a', 'APPROVED')],
      whatsapp_config: [config('a')],
    })
    expect(await refreshWaitingTemplates(db)).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('one failing account does not stop the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const rows = [template('1', 'a'), template('2', 'b')]
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('waba-a')
        ? reply({ error: { message: 'boom' } }, 500)
        : reply({ data: [{ id: '2', status: 'APPROVED' }] }))
    const db = fakeDb({ message_templates: rows, whatsapp_config: [config('a'), config('b')] })
    expect(await refreshWaitingTemplates(db)).toBe(1)
    expect(rows.map((r) => r.status)).toEqual(['PENDING', 'APPROVED'])
  })
})
