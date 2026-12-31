import { MAX_INCREASE, NO_PERMISSION } from '@/lib/ads-budget'
import { comAuditoria } from '@/lib/ads-mcp/actions'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { budgetUnits, graphGet, graphPost, MetaAdsError, readCanManage, type MetaAdsClient } from '@/lib/meta-ads'
import { forgetAccountRows, loadOwnAccounts, type Viewer } from '@/lib/platform-ads'

/**
 * Changes made by hand in the Central, one item at a time: by the owner in any
 * account, by a collaborator only in the ones handed over on the map.
 */
export type ControlLevel = 'campaign' | 'adset' | 'ad'
export type ControlAction = 'pause' | 'activate' | 'budget'

export interface ControlTarget {
  level: ControlLevel
  id: string
  accountId: string
}

export interface ControlState extends ControlTarget {
  name: string
  /** What was chosen on this item. Null when it can no longer be turned on or off. */
  on: boolean | null
  /** What really happens, counting the parents and Meta's review. */
  status: string
  /** In Meta's units: cents in most currencies. */
  budget: { value: number; kind: 'daily' | 'lifetime' } | null
  currency: string
  units: number
  /** False when the portfolio was connected without permission to change. */
  canChange: boolean
}

export interface ControlChange {
  id: number
  at: string
  action: ControlAction
  before: number | null
  after: number | null
  /** Null when it was the agent. */
  by: string | null
}

/** A refusal written for the person on the screen. */
export class ControlError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

interface Entity {
  id: string
  name?: string
  status?: string
  effective_status?: string
  account_id?: string
  daily_budget?: string
  lifetime_budget?: string
}

const BASE = 'id,name,status,effective_status,account_id'
// A field only that level has, so Meta refuses an id of another one.
const FIELDS: Record<ControlLevel, string> = {
  campaign: `${BASE},objective,daily_budget,lifetime_budget`,
  adset: `${BASE},optimization_goal,daily_budget,lifetime_budget`,
  ad: `${BASE},adset_id`,
}
const NIVEL = { campaign: 'campanha', adset: 'conjunto', ad: 'anuncio' } as const
const TOOL = { pause: 'pausar', activate: 'retomar', budget: 'alterar_orcamento' } as const

/** Read again on every request, so an account handed to someone else is lost at once. */
async function open(viewer: Viewer, target: ControlTarget) {
  const account = (await loadOwnAccounts()).find((item) => item.id === target.accountId)
  if (viewer.role !== 'super_admin' && account?.managerId !== viewer.userId) {
    throw new ControlError('Esta conta de anúncios não está com você.', 403)
  }
  if (!account) {
    throw new ControlError('Esta conta não veio de um portfólio seu, então a Central só lê os números dela.', 403)
  }
  return { account, client: account.open() }
}

async function read(client: MetaAdsClient, target: ControlTarget): Promise<Entity> {
  const entity = await graphGet<Entity>(client, target.id, { fields: FIELDS[target.level] })
  // The token may reach other accounts: the item has to be from the one asked.
  if (`act_${entity.account_id}` !== target.accountId) throw new ControlError('Este item não é desta conta.', 403)
  return entity
}

function toState(target: ControlTarget, entity: Entity, currency: string, canChange: boolean): ControlState {
  const daily = Number(entity.daily_budget) || 0
  const lifetime = Number(entity.lifetime_budget) || 0
  return {
    ...target,
    name: entity.name ?? target.id,
    on: entity.status === 'ACTIVE' ? true : entity.status === 'PAUSED' ? false : null,
    status: entity.effective_status ?? '',
    budget: daily > 0 ? { value: daily, kind: 'daily' } : lifetime > 0 ? { value: lifetime, kind: 'lifetime' } : null,
    currency,
    units: budgetUnits(currency),
    canChange,
  }
}

export async function readControl(viewer: Viewer, target: ControlTarget): Promise<ControlState> {
  const { account, client } = await open(viewer, target)
  const [entity, canManage] = await Promise.all([read(client, target), readCanManage(client)])
  // Not knowing is not a no: Meta answers when the change is tried.
  return toState(target, entity, account.currency, canManage !== false)
}

/** Only after `readControl` accepted the same person and item. */
export async function readChanges(target: ControlTarget): Promise<ControlChange[]> {
  const { data, error } = await supabaseAdmin()
    .from('mcp_audit_log')
    .select('id, created_at, tool, params, result')
    .eq('affected_id', target.id)
    .eq('status', 'ok')
    .in('tool', Object.values(TOOL))
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw error
  type Row = {
    id: number
    created_at: string
    tool: string
    params: { usuario?: string; antes?: number; valor_centavos?: number }
    result: { alterado?: boolean } | null
  }
  const rows = ((data ?? []) as Row[]).filter((row) => row.result?.alterado).slice(0, 5)
  const people = [...new Set(rows.flatMap((row) => row.params.usuario ?? []))]
  const { data: profiles, error: profilesError } = people.length
    ? await supabaseAdmin().from('profiles').select('user_id, full_name, email').in('user_id', people)
    : { data: [], error: null }
  if (profilesError) throw profilesError
  const names = new Map((profiles ?? []).map((row) => [row.user_id as string, String(row.full_name || row.email)]))
  return rows
    .map((row) => ({
      id: row.id,
      at: row.created_at,
      action: (Object.keys(TOOL) as ControlAction[]).find((action) => TOOL[action] === row.tool)!,
      before: row.params.antes ?? null,
      after: row.params.valor_centavos ?? null,
      by: row.params.usuario ? (names.get(row.params.usuario) ?? 'Pessoa removida') : null,
    }))
}

export async function changeControl(
  viewer: Viewer,
  target: ControlTarget,
  change: { action: 'pause' | 'activate' } | { action: 'budget'; value: number; expected: number },
): Promise<ControlState> {
  const state = await readControl(viewer, target)
  if (!state.canChange) {
    throw new ControlError(NO_PERMISSION, 403)
  }

  let patch: Record<string, string>
  let done: (entity: Entity) => boolean
  if (change.action === 'budget') {
    const { budget } = state
    if (!budget) throw new ControlError('O orçamento deste item não fica neste nível.')
    if (budget.value !== change.expected) {
      throw new ControlError('O orçamento mudou na Meta enquanto você editava. Confira o valor atual e tente de novo.', 409)
    }
    if (change.value > budget.value * MAX_INCREASE) {
      throw new ControlError(
        `O valor é mais de ${MAX_INCREASE} vezes o atual. Se for isso mesmo, altere no Gerenciador de Anúncios.`,
      )
    }
    const field = budget.kind === 'daily' ? 'daily_budget' : 'lifetime_budget'
    patch = { [field]: String(change.value) }
    done = (entity) => Number(entity[field]) === change.value
    if (change.value === budget.value) return state
  } else {
    const on = change.action === 'activate'
    if (state.on === null) throw new ControlError('Este item foi arquivado ou excluído e não pode mais ser alterado.')
    if (state.on === on) return state
    patch = { status: on ? 'ACTIVE' : 'PAUSED' }
    done = (entity) => entity.status === patch.status
  }

  const { client } = await open(viewer, target)
  let after: ControlState | null = null
  try {
    await comAuditoria(
      TOOL[change.action],
      {
        nivel: NIVEL[target.level],
        id: target.id,
        origem: 'central',
        usuario: viewer.userId,
        ...(change.action === 'budget' ? { antes: change.expected, valor_centavos: change.value } : {}),
      },
      null,
      async () => {
        await graphPost(client, target.id, patch)
        // Meta accepted it. Failing to read it back is not failing to change.
        const entity = await read(client, target).catch(() => null)
        if (entity) after = toState(target, entity, state.currency, true)
        return {
          id: target.id,
          conta: target.accountId,
          nome: state.name,
          moeda: state.currency,
          alterado: true,
          confirmado: entity ? done(entity) : false,
        }
      },
    )
  } finally {
    // Also when the answer was lost: the change may have happened.
    forgetAccountRows(target.accountId)
  }
  if (!after) {
    throw new ControlError('A Meta aceitou a alteração, mas não respondeu à conferência. Atualize para ver como ficou.', 502)
  }
  return after
}

/** What to say on the screen. Null for failures that are ours. */
export function explainControl(error: unknown): { message: string; status: number } | null {
  if (error instanceof ControlError) return { message: error.message, status: error.status }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return {
      message: 'A Meta demorou demais para responder. A alteração pode ter sido feita: atualize antes de repetir.',
      status: 504,
    }
  }
  if (!(error instanceof MetaAdsError)) return null
  if (error.expired) {
    return { message: 'A conexão deste portfólio venceu. O dono precisa conectá-lo de novo em Portfólios.', status: 400 }
  }
  if (error.code === 10 || error.code === 200 || error.code === 294) {
    return {
      message:
        'A Meta não deixou alterar esta conta. O dono precisa conectar o portfólio de novo, com um perfil que gerencia as campanhas.',
      status: 403,
    }
  }
  return { message: `A Meta recusou: ${error.message}`, status: 400 }
}
