import {
  graphGet,
  graphList,
  graphPost,
  METRICS,
  parseRange,
  type InsightRow,
  type MetaAdsClient,
} from '@/lib/meta-ads'
import { loadOwnAccounts, type OwnAdAccount } from '@/lib/platform-ads'
import { McpToolError } from './errors'

export type Args = Record<string, unknown>
export type Nivel = 'campanha' | 'conjunto' | 'anuncio'

const LEVEL = { campanha: 'campaign', conjunto: 'adset', anuncio: 'ad' } as const
const STATE = 'id,name,status,effective_status,account_id'
// Each list has a field the other levels do not have, so Meta refuses an id of
// another level.
const FIELDS: Record<Nivel, string> = {
  campanha: `${STATE},objective,daily_budget,lifetime_budget`,
  conjunto: `${STATE},campaign_id,optimization_goal,daily_budget,lifetime_budget`,
  anuncio: `${STATE},campaign_id,adset_id`,
}
export const OBJETIVOS = [
  'OUTCOME_AWARENESS',
  'OUTCOME_TRAFFIC',
  'OUTCOME_ENGAGEMENT',
  'OUTCOME_LEADS',
  'OUTCOME_APP_PROMOTION',
  'OUTCOME_SALES',
]

interface Entity {
  id: string
  name?: string
  status?: string
  effective_status?: string
  account_id?: string
  objective?: string
  daily_budget?: string
  lifetime_budget?: string
  campaign_id?: string
  adset_id?: string
}

// ---- Arguments -------------------------------------------------------------

function text(args: Args, key: string, max = 400): string {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new McpToolError(`${key} é obrigatório e deve ser um texto de até ${max} caracteres.`)
  }
  return value.trim()
}

function metaId(args: Args, key: string): string {
  const value = text(args, key, 40)
  if (!/^\d{5,30}$/.test(value)) throw new McpToolError(`${key} deve ter só números, entre aspas.`)
  return value
}

function oneOf<T extends string>(args: Args, key: string, allowed: readonly T[], fallback?: T): T {
  if (args[key] === undefined && fallback) return fallback
  if (!allowed.includes(args[key] as T)) throw new McpToolError(`${key} deve ser um destes: ${allowed.join(', ')}.`)
  return args[key] as T
}

export const isObject = (value: unknown): value is Args =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const nivelOf = (args: Args) => oneOf(args, 'nivel', ['campanha', 'conjunto', 'anuncio'] as const)

function contaOf(args: Args): string {
  const id = text(args, 'conta', 40)
  if (!/^(act_)?\d{5,30}$/.test(id)) throw new McpToolError('conta deve ser o id da conta de anúncios, como act_123456.')
  return id.startsWith('act_') ? id : `act_${id}`
}

/** Refuses anything over the ceiling, and everything while there is none. */
function budgetOf(args: Args, key: string): number {
  const value = args[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new McpToolError(`${key} deve ser um número inteiro maior que zero, em centavos da moeda da conta.`)
  }
  const max = Number(process.env.MCP_ORCAMENTO_MAX_CENTAVOS)
  if (!Number.isSafeInteger(max) || max <= 0) {
    throw new McpToolError('O teto MCP_ORCAMENTO_MAX_CENTAVOS não foi configurado no servidor. Sem ele, nenhum orçamento é aceito.')
  }
  if (value > max) throw new McpToolError(`Orçamento recusado: ${value} centavos passa do teto de ${max} centavos.`)
  return value
}

// ---- Accounts --------------------------------------------------------------

async function openAccount(id: string): Promise<{ account: OwnAdAccount; client: MetaAdsClient }> {
  const account = (await loadOwnAccounts()).find((item) => item.id === id)
  if (!account) throw new McpToolError(`A conta ${id} não está conectada na Central. Use listar_contas_anuncio.`)
  return { account, client: account.open() }
}

/** Finds which portfolio reads this id. Accounts outside the Central are refused. */
async function locate(nivel: Nivel, id: string) {
  const accounts = await loadOwnAccounts()
  const portfolios = [...new Map(accounts.map((account) => [account.connectionId, account])).values()]
  let failure: unknown = null
  const found = await Promise.all(
    portfolios.map(async (portfolio) => {
      try {
        const client = portfolio.open()
        const entity = await graphGet<Entity>(client, id, { fields: FIELDS[nivel] })
        const account = accounts.find(
          (item) => item.connectionId === portfolio.connectionId && item.id === `act_${entity.account_id}`,
        )
        return account ? { client, entity, account } : null
      } catch (error) {
        failure = error
        return null
      }
    }),
  )
  const match = found.find((item) => item !== null)
  if (match) return match
  if (failure) throw failure
  throw new McpToolError(`Não há item do nível ${nivel} com o id ${id} nas contas conectadas na Central.`)
}

// ---- Answers ---------------------------------------------------------------

const cents = (value?: string) => (Number(value) > 0 ? Number(value) : null)

const toState = (nivel: Nivel, entity: Entity) => ({
  nivel,
  id: entity.id,
  nome: entity.name ?? null,
  // What was chosen; the effective one also counts Meta's review and the parents.
  status: entity.status === 'ACTIVE' ? 'ativa' : entity.status === 'PAUSED' ? 'pausada' : (entity.status ?? null),
  status_efetivo: entity.effective_status ?? null,
  ...(nivel === 'campanha' ? { objetivo: entity.objective ?? null } : { campanha_id: entity.campaign_id ?? null }),
  ...(nivel === 'anuncio'
    ? { conjunto_id: entity.adset_id ?? null }
    : {
        orcamento_diario_centavos: cents(entity.daily_budget),
        orcamento_vitalicio_centavos: cents(entity.lifetime_budget),
      }),
})

const reread = (client: MetaAdsClient, nivel: Nivel, id: string) =>
  graphGet<Entity>(client, id, { fields: FIELDS[nivel] })

// ---- Reading ---------------------------------------------------------------

export async function listarContas() {
  return {
    contas: (await loadOwnAccounts()).map(({ id, name, currency, status }) => ({
      id,
      nome: name,
      status: status === 1 ? 'ativa' : 'com restrição',
      status_meta: status,
      moeda: currency,
    })),
  }
}

export async function listar(nivel: Nivel, args: Args) {
  const campanha = nivel !== 'campanha' && args.campanha_id !== undefined ? metaId(args, 'campanha_id') : null
  const { account, client } = await openAccount(contaOf(args))
  const rows = await graphList<Entity>(client, `${account.id}/${LEVEL[nivel]}s`, {
    fields: FIELDS[nivel],
    ...(campanha && { filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: [campanha] }]) }),
  })
  return { conta: account.id, moeda: account.currency, itens: rows.map((row) => toState(nivel, row)) }
}

type MetricRow = InsightRow & { clicks?: string; ctr?: string; cpc?: string }
type ActionRow = { action_type: string; value: string }

const byType = (rows: ActionRow[] | undefined) =>
  Object.fromEntries((rows ?? []).map((row) => [row.action_type, Number(row.value) || 0]))

const toNumbers = (row: MetricRow | undefined) => ({
  gasto: Number(row?.spend) || 0,
  impressoes: Number(row?.impressions) || 0,
  cliques: Number(row?.clicks) || 0,
  cliques_no_link: Number(row?.inline_link_clicks) || 0,
  ctr: Number(row?.ctr) || 0,
  cpc: row?.cpc ? Number(row.cpc) : null,
  conversoes: byType(row?.actions),
  valores: byType(row?.action_values),
})

export async function metricas(args: Args) {
  const nivel = nivelOf(args)
  const level = LEVEL[nivel]
  const range = parseRange(text(args, 'desde', 10), text(args, 'ate', 10))
  if (!range) throw new McpToolError('Período inválido: use desde e ate como AAAA-MM-DD, com no máximo 366 dias.')
  const params = {
    level,
    time_range: JSON.stringify(range),
    fields: `${level}_id,${level}_name,${METRICS},clicks,ctr,cpc`,
  }
  const periodo = { desde: range.since, ate: range.until }
  if (args.id !== undefined) {
    const { client, entity, account } = await locate(nivel, metaId(args, 'id'))
    const [row] = await graphList<MetricRow>(client, `${entity.id}/insights`, params)
    const item = { id: entity.id, nome: entity.name ?? null, ...toNumbers(row) }
    return { conta: account.id, moeda: account.currency, nivel, periodo, sem_veiculacao: !row, itens: [item] }
  }
  const { account, client } = await openAccount(contaOf(args))
  const rows = await graphList<MetricRow>(client, `${account.id}/insights`, params)
  return {
    conta: account.id,
    moeda: account.currency,
    nivel,
    periodo,
    sem_veiculacao: rows.length === 0,
    itens: rows.map((row) => ({ id: row[`${level}_id`], nome: row[`${level}_name`], ...toNumbers(row) })),
  }
}

// ---- Writing ---------------------------------------------------------------

export const ESCRITAS = ['pausar', 'retomar', 'alterar_orcamento', 'publicar_campanha'] as const
export type Escrita = (typeof ESCRITAS)[number]

/** Checks the arguments without calling Meta. Also used when scheduling. */
export function validarEscrita(tool: Escrita, args: Args) {
  if (tool === 'pausar' || tool === 'retomar') {
    return { tool, nivel: nivelOf(args), id: metaId(args, 'id') } as const
  }
  if (tool === 'alterar_orcamento') {
    const nivel = oneOf(args, 'nivel', ['campanha', 'conjunto'] as const)
    return { tool, nivel, id: metaId(args, 'id'), valor: budgetOf(args, 'valor_centavos') } as const
  }

  const { conjunto, anuncios = [], categorias_especiais: categorias = [] } = args
  if (conjunto !== undefined && !isObject(conjunto)) throw new McpToolError('conjunto deve ser um objeto.')
  if (conjunto && !isObject(conjunto.publico)) throw new McpToolError('conjunto.publico deve ser o targeting da Meta.')
  if (!Array.isArray(anuncios) || anuncios.length > 10 || !anuncios.every(isObject)) {
    throw new McpToolError('anuncios deve ser uma lista de até 10 objetos.')
  }
  if (anuncios.length > 0 && !conjunto) throw new McpToolError('Para criar anuncios, informe também o conjunto.')
  if (!Array.isArray(categorias) || !categorias.every((item) => typeof item === 'string')) {
    throw new McpToolError('categorias_especiais deve ser uma lista de textos.')
  }
  const optional = (source: Args, key: string) => (source[key] === undefined ? undefined : text(source, key, 60))
  return {
    tool,
    conta: contaOf(args),
    nome: text(args, 'nome'),
    objetivo: oneOf(args, 'objetivo', OBJETIVOS),
    valor: budgetOf(args, 'orcamento_centavos'),
    tipo: oneOf(args, 'tipo_orcamento', ['diario', 'vitalicio'] as const, 'diario'),
    categorias: categorias as string[],
    conjunto: conjunto
      ? {
          nome: text(conjunto, 'nome'),
          otimizacao: text(conjunto, 'otimizacao', 60),
          cobranca: optional(conjunto, 'cobranca') ?? 'IMPRESSIONS',
          publico: conjunto.publico as Args,
          objeto: isObject(conjunto.objeto_promovido) ? conjunto.objeto_promovido : undefined,
          destino: optional(conjunto, 'destino'),
          inicio: optional(conjunto, 'inicio'),
          fim: optional(conjunto, 'fim'),
        }
      : null,
    anuncios: anuncios.map((item) => ({ nome: text(item, 'nome'), criativo: metaId(item, 'criativo_id') })),
  } as const
}

function budgetKey(nivel: Nivel, entity: Entity) {
  if (cents(entity.daily_budget)) return 'daily_budget'
  if (cents(entity.lifetime_budget)) return 'lifetime_budget'
  const other = nivel === 'campanha' ? 'conjunto' : 'campanha'
  throw new McpToolError(`O orçamento deste item não fica no nível ${nivel}. Altere no nível ${other}.`)
}

/** What the owner sees before approving: the account and the item as they are now. */
export async function descrever(tool: Escrita, args: Args) {
  const input = validarEscrita(tool, args)
  if (input.tool === 'publicar_campanha') {
    const { account } = await openAccount(input.conta)
    return { conta: account.id, conta_nome: account.name, moeda: account.currency, nome: input.nome }
  }
  const { entity, account } = await locate(input.nivel, input.id)
  if (input.tool === 'alterar_orcamento') budgetKey(input.nivel, entity)
  return { conta: account.id, conta_nome: account.name, moeda: account.currency, ...toState(input.nivel, entity) }
}

/** Every write answers with what Meta shows afterwards. */
export async function escrever(tool: Escrita, args: Args): Promise<{ id: string; [key: string]: unknown }> {
  const input = validarEscrita(tool, args)
  if (input.tool === 'publicar_campanha') return publicar(input)

  const { client, entity, account } = await locate(input.nivel, input.id)
  const finish = async (alterado: boolean, matches: (state: Entity) => boolean) => {
    const state = alterado ? await reread(client, input.nivel, input.id) : entity
    return {
      conta: account.id,
      moeda: account.currency,
      ...toState(input.nivel, state),
      alterado,
      confirmado: matches(state),
    }
  }

  if (input.tool === 'alterar_orcamento') {
    const key = budgetKey(input.nivel, entity)
    const changed = Number(entity[key]) !== input.valor
    if (changed) await graphPost(client, input.id, { [key]: String(input.valor) })
    return finish(changed, (state) => Number(state[key]) === input.valor)
  }

  const wanted = input.tool === 'pausar' ? 'PAUSED' : 'ACTIVE'
  const changed = entity.status !== wanted
  if (changed) await graphPost(client, input.id, { status: wanted })
  return finish(changed, (state) => state.status === wanted)
}

type Publicacao = Extract<ReturnType<typeof validarEscrita>, { tool: 'publicar_campanha' }>

async function publicar(input: Publicacao) {
  const { account, client } = await openAccount(input.conta)
  // Always paused: turning on is a separate decision.
  const create = (path: string, params: Record<string, string>) =>
    graphPost<{ id: string }>(client, `${account.id}/${path}`, { ...params, status: 'PAUSED' })

  const campaign = await create('campaigns', {
    name: input.nome,
    objective: input.objetivo,
    special_ad_categories: JSON.stringify(input.categorias),
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    [input.tipo === 'diario' ? 'daily_budget' : 'lifetime_budget']: String(input.valor),
  })

  // From here on the campaign exists: a failure must say what was created.
  let conjuntoId: string | null = null
  const anuncioIds: string[] = []
  try {
    if (input.conjunto) {
      const set = input.conjunto
      const adset = await create('adsets', {
        name: set.nome,
        campaign_id: campaign.id,
        optimization_goal: set.otimizacao,
        billing_event: set.cobranca,
        targeting: JSON.stringify(set.publico),
        ...(set.objeto && { promoted_object: JSON.stringify(set.objeto) }),
        ...(set.destino && { destination_type: set.destino }),
        ...(set.inicio && { start_time: set.inicio }),
        ...(set.fim && { end_time: set.fim }),
      })
      conjuntoId = adset.id
      for (const ad of input.anuncios) {
        const created = await create('ads', {
          name: ad.nome,
          adset_id: adset.id,
          creative: JSON.stringify({ creative_id: ad.criativo }),
        })
        anuncioIds.push(created.id)
      }
    }
    const [state, adset, ads] = await Promise.all([
      reread(client, 'campanha', campaign.id),
      conjuntoId ? reread(client, 'conjunto', conjuntoId) : null,
      Promise.all(anuncioIds.map((id) => reread(client, 'anuncio', id))),
    ])
    return {
      conta: account.id,
      moeda: account.currency,
      ...toState('campanha', state),
      conjunto: adset && toState('conjunto', adset),
      anuncios: ads.map((ad) => toState('anuncio', ad)),
      confirmado: [state, ...(adset ? [adset] : []), ...ads].every((item) => item.status === 'PAUSED'),
    }
  } catch (error) {
    throw new PartialPublishError(campaign.id, conjuntoId, anuncioIds, error)
  }
}

/** The campaign exists, but something after it failed. */
export class PartialPublishError extends McpToolError {
  constructor(
    readonly campaignId: string,
    conjuntoId: string | null,
    anuncioIds: string[],
    readonly reason: unknown,
  ) {
    super(
      `A campanha ${campaignId} foi criada pausada, mas o restante não terminou. Não publique de novo. ` +
        `Criados: conjunto ${conjuntoId ?? 'nenhum'}, anúncios ${anuncioIds.join(', ') || 'nenhum'}.`,
    )
  }
}
