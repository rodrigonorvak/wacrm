import { supabaseAdmin } from '@/lib/flows/admin-client'
import { ESCRITAS, escrever, isObject, PartialPublishError, validarEscrita, type Args, type Escrita } from './campaigns'
import { describeError, McpToolError } from './errors'

export const explain = (error: unknown) =>
  error instanceof PartialPublishError ? `${error.message} ${describeError(error.reason)}` : describeError(error)

/** The log line comes first: without it, nothing is changed on Meta. */
export async function executarEscrita(tool: Escrita, params: Args, scheduleId: string | null = null) {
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
    const result = await escrever(tool, params)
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

// ---- Scheduling ------------------------------------------------------------

const COLUMNS = 'id, tool, params, run_at, status, result, error, created_at, finished_at'
const STATUS = {
  pending: 'pendente',
  running: 'executando',
  done: 'feito',
  failed: 'falhou',
  canceled: 'cancelado',
}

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
})

const WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/
const YEAR_MS = 366 * 86_400_000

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
  const { data, error } = await supabaseAdmin()
    .from('mcp_scheduled_actions')
    .insert({ tool, params: args.parametros, run_at: new Date(when).toISOString() })
    .select(COLUMNS)
    .single()
  if (error) throw error
  return toAgendamento(data as Scheduled)
}

export async function listarAgendamentos(args: Args) {
  let query = supabaseAdmin().from('mcp_scheduled_actions').select(COLUMNS)
  if (args.status !== undefined) {
    const status = Object.entries(STATUS).find(([, label]) => label === args.status)?.[0]
    if (!status) throw new McpToolError(`status deve ser um destes: ${Object.values(STATUS).join(', ')}.`)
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
    .eq('status', 'pending')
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
