import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>

const mocks = vi.hoisted(() => ({
  graphGet: vi.fn(),
  graphList: vi.fn(),
  graphPost: vi.fn(),
  avisar: vi.fn(),
  tables: {} as Record<string, Record<string, unknown>[]>,
  auditFails: false,
}))

vi.mock('@/lib/meta-ads', async (original) => ({
  ...(await original<typeof import('@/lib/meta-ads')>()),
  graphGet: mocks.graphGet,
  graphList: mocks.graphList,
  graphPost: mocks.graphPost,
}))
vi.mock('@/lib/platform-ads', () => ({
  loadOwnAccounts: async () => [
    { id: 'act_11111', name: 'Conta', currency: 'BRL', status: 1, connectionId: 'p1', open: () => ({}) },
  ],
}))
vi.mock('./notify', () => ({ avisarPedido: mocks.avisar }))
vi.mock('@/lib/shared-rate-limit', () => ({ clientIp: () => 'ip', limitPublicRequest: async () => null }))

/** Just enough of the Supabase query builder, over arrays. */
function from(table: string) {
  const rows = (mocks.tables[table] ??= [])
  const filters: ((row: Row) => boolean)[] = []
  let patch: Row | null = null
  let inserted: Row | null = null
  const run = () => {
    if (inserted) {
      if (mocks.auditFails && table === 'mcp_audit_log') return { data: null, error: new Error('db down') }
      rows.push(inserted)
      return { data: [inserted], error: null }
    }
    const found = rows.filter((row) => filters.every((test) => test(row)))
    if (patch) found.forEach((row) => Object.assign(row, patch))
    return { data: found.map((row) => ({ ...row })), error: null }
  }
  const one = async () => {
    const { data, error } = run()
    return { data: data?.[0] ?? null, error }
  }
  const query = {
    insert: (row: Row) => {
      const id = table === 'mcp_audit_log' ? rows.length + 1 : `00000000-0000-4000-8000-00000000000${rows.length}`
      inserted = { id, status: table === 'mcp_audit_log' ? 'started' : 'pending', ...row }
      return query
    },
    update: (row: Row) => ((patch = row), query),
    select: () => query,
    order: () => query,
    limit: () => query,
    eq: (key: string, value: unknown) => (filters.push((row) => row[key] === value), query),
    in: (key: string, values: unknown[]) => (filters.push((row) => values.includes(row[key])), query),
    gt: (key: string, value: string) => (filters.push((row) => String(row[key]) > value), query),
    lt: (key: string, value: string) => (filters.push((row) => String(row[key]) < value), query),
    lte: (key: string, value: string) => (filters.push((row) => String(row[key]) <= value), query),
    single: one,
    maybeSingle: one,
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return query
}
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({ from }) }))

import { POST } from '@/app/api/mcp/route'
import { MetaAdsError } from '@/lib/meta-ads'
import { decidirPedido, executarAgendados } from './actions'

const TOKEN = 't'.repeat(43)
const ID = '120000000001'

const post = (body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }, query = '') =>
  POST(
    new Request(`https://crm.example/api/mcp${query}`, {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

async function call(name: string, args: Row) {
  const response = await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  const { result } = await response.json()
  return { error: result.isError ? (result.content[0].text as string) : null, data: result.structuredContent }
}

const audit = () => mocks.tables.mcp_audit_log ?? []

/** Meta with one campaign: writes change what is read next. */
let meta: Row

beforeEach(() => {
  vi.stubEnv('MCP_TOKEN', TOKEN)
  vi.stubEnv('MCP_ORCAMENTO_MAX_CENTAVOS', '10000')
  mocks.tables = {}
  mocks.auditFails = false
  mocks.avisar.mockReset()
  meta = { id: ID, name: 'C', status: 'ACTIVE', effective_status: 'ACTIVE', account_id: '11111', daily_budget: '5000' }
  mocks.graphGet.mockReset().mockImplementation(async (_client, id) => ({ ...meta, id }))
  mocks.graphPost.mockReset().mockImplementation(async (_client, _path, params) => {
    Object.assign(meta, params)
    return { id: ID }
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('POST /api/mcp', () => {
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' }

  it('refuses without the right token in the header', async () => {
    expect((await post(list, {})).status).toBe(401)
    expect((await post(list, { Authorization: 'Bearer wrong' })).status).toBe(401)
    expect((await post(list, {}, `?token=${TOKEN}&access_token=${TOKEN}`)).status).toBe(401)
  })

  it('stays closed while the server has no strong token', async () => {
    vi.stubEnv('MCP_TOKEN', '')
    expect((await post(list, { Authorization: 'Bearer ' })).status).toBe(401)
    vi.stubEnv('MCP_TOKEN', 'short')
    expect((await post(list, { Authorization: 'Bearer short' })).status).toBe(401)
  })

  it('speaks MCP: initialize, notification, list and unknown method', async () => {
    const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    expect((await init.json()).result.protocolVersion).toBe('2025-06-18')
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
    expect((await (await post(list)).json()).result.tools).toHaveLength(12)
    expect((await (await post({ ...list, method: 'x' })).json()).error.code).toBe(-32601)
    expect((await post('{')).status).toBe(400)
  })
})

describe('writing', () => {
  it('pauses, reads the state again and logs it', async () => {
    const { data } = await call('pausar', { nivel: 'campanha', id: ID })
    expect(mocks.graphPost).toHaveBeenCalledWith({}, ID, { status: 'PAUSED' })
    expect(data).toMatchObject({ status: 'pausada', alterado: true, confirmado: true })
    expect(audit()).toMatchObject([{ tool: 'pausar', status: 'ok', affected_id: ID }])
  })

  it('does not write again when it is already paused', async () => {
    meta.status = 'PAUSED'
    const { data, error } = await call('pausar', { nivel: 'campanha', id: ID })
    expect(error).toBeNull()
    expect(data).toMatchObject({ status: 'pausada', alterado: false, confirmado: true })
    expect(mocks.graphPost).not.toHaveBeenCalled()
    expect(audit()).toHaveLength(1)
  })

  it('refuses an item of an account outside the Central', async () => {
    meta.account_id = '99999'
    expect((await call('pausar', { nivel: 'campanha', id: ID })).error).toContain('contas conectadas na Central')
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('changes nothing when the audit cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.auditFails = true
    expect((await call('pausar', { nivel: 'campanha', id: ID })).error).toContain('Falha interna')
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('refuses budgets that are invalid, over the ceiling or without a ceiling', async () => {
    const change = (valor_centavos: unknown) => call('alterar_orcamento', { nivel: 'campanha', id: ID, valor_centavos })
    expect((await change(0)).error).toContain('maior que zero')
    expect((await change(10.5)).error).toContain('inteiro')
    expect((await change(10001)).error).toContain('teto de 10000')
    vi.stubEnv('MCP_ORCAMENTO_MAX_CENTAVOS', '')
    expect((await change(100)).error).toContain('não foi configurado')
    expect(mocks.graphPost).not.toHaveBeenCalled()
  })

  it('changes the kind of budget the item already uses', async () => {
    const args = { nivel: 'campanha', id: ID, valor_centavos: 6000 }
    expect((await call('alterar_orcamento', args)).data).toMatchObject({
      orcamento_diario_centavos: 6000,
      confirmado: true,
    })
    expect(mocks.graphPost).toHaveBeenCalledWith({}, ID, { daily_budget: '6000' })
    delete meta.daily_budget
    expect((await call('alterar_orcamento', args)).error).toContain('Altere no nível conjunto')
  })

  const campaign = {
    conta: 'act_11111',
    nome: 'Nova',
    objetivo: 'OUTCOME_LEADS',
    orcamento_centavos: 3000,
    conjunto: { nome: 'A', otimizacao: 'LEAD_GENERATION', publico: {} },
    anuncios: [{ nome: 'AD', criativo_id: '55555' }],
  }

  it('creates everything paused', async () => {
    const { data } = await call('publicar_campanha', { ...campaign, status: 'ACTIVE' })
    expect(mocks.graphPost.mock.calls.map(([, path, params]) => [path, params.status])).toEqual([
      ['act_11111/campaigns', 'PAUSED'],
      ['act_11111/adsets', 'PAUSED'],
      ['act_11111/ads', 'PAUSED'],
    ])
    expect(data).toMatchObject({ id: ID, status: 'pausada', confirmado: true })
  })

  it('tells what was created when the ad set fails, without leaking the token', async () => {
    mocks.graphPost
      .mockResolvedValueOnce({ id: ID })
      .mockRejectedValueOnce(new MetaAdsError('Invalid targeting EAAabcdefghijklmnop', false, 100))
    const { error } = await call('publicar_campanha', campaign)
    expect(error).toContain(`A campanha ${ID} foi criada pausada`)
    expect(error).toContain('Erro da Meta 100: Invalid targeting ***')
    expect(audit()).toMatchObject([{ status: 'error', affected_id: ID }])
  })
})

describe('scheduling', () => {
  const soon = (ms: number) => new Date(Date.now() + ms).toISOString()
  const pause = { ferramenta: 'pausar', parametros: { nivel: 'campanha', id: ID } }

  it('asks for a zone and a future date, and checks the ceiling early', async () => {
    expect((await call('agendar_acao', { ...pause, executar_em: '2030-01-01T04:00:00' })).error).toContain('fuso')
    expect((await call('agendar_acao', { ...pause, executar_em: soon(-1000) })).error).toContain('futuro')
    const budget = { ferramenta: 'alterar_orcamento', parametros: { nivel: 'campanha', id: ID, valor_centavos: 99999 } }
    expect((await call('agendar_acao', { ...budget, executar_em: soon(60_000) })).error).toContain('teto')
  })

  const approve = (id: string) => decidirPedido(id, 'aprovar', 'owner', null)

  it('never runs without the approval, and tells the agent it expired', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { data } = await call('agendar_acao', { ...pause, executar_em: soon(60_000), motivo: 'CPA alto' })
    expect(data).toMatchObject({
      status: 'aguardando_aprovacao',
      motivo: 'CPA alto',
      contexto: { conta: 'act_11111', conta_nome: 'Conta', nome: 'C', orcamento_diario_centavos: 5000 },
    })
    expect(mocks.avisar).toHaveBeenCalledWith('C')
    vi.setSystemTime(Date.now() + 61_000)
    expect(await approve(data.id)).toBeNull()
    expect(await executarAgendados()).toEqual({ executed: 0 })
    expect(mocks.graphPost).not.toHaveBeenCalled()
    expect((await call('listar_agendamentos', { status: 'expirado' })).data.agendamentos).toHaveLength(1)
    expect(await approve(data.id)).toBeNull()
  })

  it('does not run what was refused, and a refusal cannot be approved later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { data } = await call('agendar_acao', { ...pause, executar_em: soon(60_000) })
    expect(await decidirPedido(data.id, 'recusar', 'owner', 'caro')).toMatchObject({
      status: 'recusado',
      observacao: 'caro',
    })
    expect(await approve(data.id)).toBeNull()
    vi.setSystemTime(Date.now() + 61_000)
    expect(await executarAgendados()).toEqual({ executed: 0 })
  })

  it('gives the agent no way to approve', async () => {
    const { data } = await call('agendar_acao', { ...pause, executar_em: soon(60_000), status: 'pending', approved_at: soon(0) })
    expect(data.status).toBe('aguardando_aprovacao')
    expect(mocks.tables.mcp_scheduled_actions[0]).not.toHaveProperty('approved_at')
  })

  it('refuses to ask for a budget the item does not hold', async () => {
    delete meta.daily_budget
    const budget = { ferramenta: 'alterar_orcamento', parametros: { nivel: 'campanha', id: ID, valor_centavos: 6000 } }
    expect((await call('agendar_acao', { ...budget, executar_em: soon(60_000) })).error).toContain('nível conjunto')
    expect(mocks.tables.mcp_scheduled_actions ?? []).toHaveLength(0)
  })

  it('runs once, when the time comes, and logs it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { data } = await call('agendar_acao', { ...pause, executar_em: soon(60_000) })
    expect(await approve(data.id)).toMatchObject({ status: 'pendente' })
    expect(await approve(data.id)).toBeNull()
    expect(await executarAgendados()).toEqual({ executed: 0 })
    vi.setSystemTime(Date.now() + 61_000)
    expect(await executarAgendados()).toEqual({ executed: 1 })
    expect(await executarAgendados()).toEqual({ executed: 0 })
    expect(mocks.graphPost).toHaveBeenCalledOnce()
    expect(mocks.tables.mcp_scheduled_actions).toMatchObject([{ status: 'done' }])
    expect(audit()).toMatchObject([{ schedule_id: data.id, status: 'ok' }])
    expect((await call('cancelar_agendamento', { id: data.id })).error).toContain('não pode mais ser cancelado')
  })

  it('does not run what was canceled or is more than an hour late', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const first = await call('agendar_acao', { ...pause, executar_em: soon(60_000) })
    const second = await call('agendar_acao', { ...pause, executar_em: soon(60_000) })
    await approve(first.data.id)
    await approve(second.data.id)
    expect((await call('cancelar_agendamento', { id: first.data.id })).data.status).toBe('cancelado')
    vi.setSystemTime(Date.now() + 2 * 3_600_000)
    await executarAgendados()
    expect(mocks.graphPost).not.toHaveBeenCalled()
    expect(mocks.tables.mcp_scheduled_actions.map((row) => row.status)).toEqual(['canceled', 'failed'])
  })
})
