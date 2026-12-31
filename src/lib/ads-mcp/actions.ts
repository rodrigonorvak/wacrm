import { supabaseAdmin } from '@/lib/flows/admin-client'
import { descrever, ESCRITAS, escrever, isObject, PartialPublishError, validarEscrita, type Args, type Escrita } from './campaigns'
import { describeError, McpToolError } from './errors'
import { avisarPedido } from './notify'

export const explain = (error: unknown) =>
  error instanceof PartialPublishError ? `${error.message} ${describeError(error.reason)}` : describeError(error)

/** The log line comes first: without it, nothing is changed on Meta. */
export async function comAuditoria<T extends { id: string }>(
  tool: Escrita,
  params: Args,
  scheduleId: string | null,
  run: () => Promise<T>,
) {
  const db = supabaseAdmin()
  const { data: log, error: logError } = await db
    .from('mcp_audit_log')
    .insert({ tool, params, schedule_id: scheduleId, affected_id: typeof params.id === 'string' ? params.id : null })
    .select('id')
    .single()
  if (logError) throw logError

  const close = async (patch: Record<string, unknown>) => {
    const { error } = await db.from('mcp_audit_log').update(patch).eq('id', log.id)
    if (error) console.error('[mcp] audit not closed:', log.id, error.message)
  }
  try {
    const result = await run()
    await close({ status: 'ok', result, affected_id: result.id })
    return { ...result, auditoria_id: log.id }
  } catch (error) {
    await close({
      status: 'error',
      result: { erro: explain(error) },
      ...(error instanceof PartialPublishError && { affected_id: error.campaignId }),
    })
    throw error
  }
}

export const executarEscrita = (tool: Escrita, params: Args, scheduleId: string | null = null) =>
  comAuditoria(tool, params, scheduleId, () => escrever(tool, params))

// ---- Scheduling ------------------------------------------------------------

const COLUMNS =
  'id, tool, params, run_at, status, result, error, created_at, finished_at, reason, context, decided_at, decision_note'
const STATUS = {
  awaiting: 'aguardando_aprovacao',
  pending: 'pendente',
  running: 'executando',
  done: 'feito',
  failed: 'falhou',
  canceled: 'cancelado',
  rejected: 'recusado',
  expired: 'expirado',
} as const
export const STATUS_AGENDAMENTO = Object.values(STATUS)

interface Scheduled {
  id: string
  tool: Escrita
  params: Args
  run_at: string
  status: keyof typeof STATUS
  result: unknown
  error: string | null
  created_at: string
  finished_at: string | null
  reason: string | null
  context: Awaited<ReturnType<typeof descrever>> | null
  decided_at: string | null
  decision_note: string | null
}

const toAgendamento = (row: Scheduled) => ({
  id: row.id,
  ferramenta: row.tool,
  parametros: row.params,
  executar_em: row.run_at,
  status: STATUS[row.status],
  resultado: row.result,
  erro: row.error,
  criado_em: row.created_at,
  terminado_em: row.finished_at,
  motivo: row.reason,
  contexto: row.context,
  decidido_em: row.decided_at,
  observacao: row.decision_note,
})
export type Agendamento = ReturnType<typeof toAgendamento>

const WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/
const YEAR_MS = 366 * 86_400_000

/** Only asks: it runs if the owner approves it in the Central before the time. */
export async function agendar(args: Args) {
  const tool = args.ferramenta as Escrita
  if (!ESCRITAS.includes(tool)) throw new McpToolError(`ferramenta deve ser uma destas: ${ESCRITAS.join(', ')}.`)
  if (!isObject(args.parametros)) {
    throw new McpToolError('parametros deve ser um objeto com os parâmetros da ferramenta.')
  }
  validarEscrita(tool, args.parametros)
  const when =
    typeof args.executar_em === 'string' && WITH_ZONE.test(args.executar_em) ? Date.parse(args.executar_em) : NaN
  if (Number.isNaN(when)) {
    throw new McpToolError('executar_em deve ter data, hora e fuso, como 2026-12-20T08:00:00-03:00.')
  }
  if (when <= Date.now() || when > Date.now() + YEAR_MS) {
    throw new McpToolError('executar_em deve estar no futuro, em até um ano.')
  }
  const { motivo } = args
  if (motivo !== undefined && (typeof motivo !== 'string' || motivo.length > 500)) {
    throw new McpToolError('motivo deve ser um texto de até 500 caracteres.')
  }
  const context = await descrever(tool, args.parametros)
  const { data, error } = await supabaseAdmin()
    .from('mcp_scheduled_actions')
    .insert({
      tool,
      params: args.parametros,
      run_at: new Date(when).toISOString(),
      status: 'awaiting',
      reason: motivo?.trim() || null,
      context,
    })
    .select(COLUMNS)
    .single()
  if (error) throw error
  await avisarPedido(context.nome)
  return {
    ...toAgendamento(data as Scheduled),
    aviso: 'Ainda não vai rodar. O administrador precisa aprovar na Central, em Anúncios → Aprovações, antes do horário.',
  }
}

export async function listarAgendamentos(args: Args) {
  let query = supabaseAdmin().from('mcp_scheduled_actions').select(COLUMNS)
  if (args.status !== undefined) {
    const status = Object.entries(STATUS).find(([, label]) => label === args.status)?.[0]
    if (!status) throw new McpToolError(`status deve ser um destes: ${STATUS_AGENDAMENTO.join(', ')}.`)
    query = query.eq('status', status)
  }
  const { data, error } = await query.order('run_at', { ascending: false }).limit(100)
  if (error) throw error
  return { agendamentos: ((data ?? []) as Scheduled[]).map(toAgendamento) }
}

export async function cancelarAgendamento(args: Args) {
  if (typeof args.id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(args.id)) {
    throw new McpToolError('id deve ser o id do agendamento.')
  }
  const db = supabaseAdmin()
  const { error } = await db
    .from('mcp_scheduled_actions')
    .update({ status: 'canceled', finished_at: new Date().toISOString() })
    .eq('id', args.id)
    .in('status', ['awaiting', 'pending'])
  if (error) throw error
  const { data, error: readError } = await db
    .from('mcp_scheduled_actions')
    .select(COLUMNS)
    .eq('id', args.id)
    .maybeSingle()
  if (readError) throw readError
  if (!data) throw new McpToolError('Agendamento não encontrado.')
  const row = toAgendamento(data as Scheduled)
  if (row.status !== STATUS.canceled) {
    throw new McpToolError(`Este agendamento não pode mais ser cancelado. Status: ${row.status}.`)
  }
  return row
}

// ---- Approval (the Central only: no MCP tool reaches this) -------------------

export async function listarPedidos() {
  const table = () => supabaseAdmin().from('mcp_scheduled_actions').select(COLUMNS)
  const [open, closed] = await Promise.all([
    table().in('status', ['awaiting', 'pending', 'running']).order('run_at').limit(200),
    table()
      .in('status', ['done', 'failed', 'canceled', 'rejected', 'expired'])
      .order('run_at', { ascending: false })
      .limit(30),
  ])
  if (open.error) throw open.error
  if (closed.error) throw closed.error
  const rows = (data: unknown) => ((data ?? []) as Scheduled[]).map(toAgendamento)
  return { abertos: rows(open.data), encerrados: rows(closed.data) }
}

export type Decisao = 'aprovar' | 'recusar' | 'cancelar'

/** Null when it was already decided, has started or its time has passed. */
export async function decidirPedido(id: string, decisao: Decisao, userId: string, nota: string | null) {
  const now = new Date().toISOString()
  const decided = { decided_by: userId, decided_at: now, decision_note: nota }
  const patch = {
    aprovar: { ...decided, status: 'pending', approved_at: now },
    recusar: { ...decided, status: 'rejected', finished_at: now },
    cancelar: { ...decided, status: 'canceled', finished_at: now },
  }[decisao]
  let query = supabaseAdmin()
    .from('mcp_scheduled_actions')
    .update(patch)
    .eq('id', id)
    .eq('status', decisao === 'cancelar' ? 'pending' : 'awaiting')
  if (decisao === 'aprovar') query = query.gt('run_at', now)
  const { data, error } = await query.select(COLUMNS).maybeSingle()
  if (error) throw error
  return data ? toAgendamento(data as Scheduled) : null
}

const LATE_MS = 60 * 60_000
const STUCK_MS = 5 * 60_000
const BUDGET_MS = 20_000

/** Runs what is due. Claiming each row first keeps two calls from repeating it. */
export async function executarAgendados() {
  const db = supabaseAdmin()
  const now = Date.now()
  const finish = async (id: string, patch: Record<string, unknown>) => {
    const { error } = await db
      .from('mcp_scheduled_actions')
      .update({ ...patch, finished_at: new Date().toISOString() })
      .eq('id', id)
    if (error) throw error
  }

  // Cut in the middle: it may have worked, so it is never repeated.
  const { error: stuckError } = await db
    .from('mcp_scheduled_actions')
    .update({
      status: 'failed',
      error: 'A execução foi interrompida e o resultado é desconhecido. Consulte o estado na Meta.',
      finished_at: new Date(now).toISOString(),
    })
    .eq('status', 'running')
    .lt('started_at', new Date(now - STUCK_MS).toISOString())
  if (stuckError) throw stuckError

  const { error: expireError } = await db
    .from('mcp_scheduled_actions')
    .update({ status: 'expired', finished_at: new Date(now).toISOString() })
    .eq('status', 'awaiting')
    .lte('run_at', new Date(now).toISOString())
  if (expireError) throw expireError

  const { data, error } = await db
    .from('mcp_scheduled_actions')
    .select(COLUMNS)
    .eq('status', 'pending')
    .lte('run_at', new Date(now).toISOString())
    .order('run_at')
    .limit(10)
  if (error) throw error

  let executed = 0
  for (const row of (data ?? []) as Scheduled[]) {
    // The rest waits for the next minute instead of being cut by the server.
    if (Date.now() - now > BUDGET_MS) break
    const { data: claimed, error: claimError } = await db
      .from('mcp_scheduled_actions')
      .update({ status: 'running', started_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()
    if (claimError) throw claimError
    if (!claimed) continue
    if (now - Date.parse(row.run_at) > LATE_MS) {
      await finish(row.id, { status: 'failed', error: 'Passou mais de uma hora do horário marcado. Não foi executado.' })
      continue
    }
    let outcome: Record<string, unknown>
    try {
      outcome = { status: 'done', result: await executarEscrita(row.tool, row.params, row.id) }
    } catch (failure) {
      outcome = { status: 'failed', error: explain(failure) }
    }
    await finish(row.id, outcome)
    executed++
  }
  return { executed }
}
