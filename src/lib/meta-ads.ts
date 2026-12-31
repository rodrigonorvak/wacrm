import { mapPool } from '@/lib/map-pool'
import crypto from 'crypto'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { MetaAppRow } from '@/lib/meta-apps'
import { appApiBase } from '@/lib/whatsapp/platform-app'

export interface AdAccount {
  id: string
  name: string
  currency: string
  /** Meta's account_status: 1 is active. */
  status?: number
}

export interface AdMetrics {
  spend: number
  reach: number
  impressions: number
  linkClicks: number
  pageViews: number
  carts: number
  checkouts: number
  conversations: number
  leads: number
  purchases: number
  purchaseValue: number
}

export interface AdCampaign extends AdMetrics {
  id: string
  name: string
  status: string
}

export interface AdsReport {
  totals: AdMetrics
  daily: { day: string; spend: number }[]
  campaigns: AdCampaign[]
}

export interface AdsConnection {
  account_id: string
  platform_app_id: string
  access_token_enc: string
  ad_account_id: string | null
  ad_account_name: string | null
  currency: string | null
}

/** `expired` means the person has to connect again. */
export class MetaAdsError extends Error {
  constructor(
    message: string,
    readonly expired = false,
    /** Meta's error code, when it sent one. */
    readonly code: number | null = null,
    /** True when Meta says the access was taken back, not just a failure. */
    readonly ended = false,
  ) {
    super(message)
  }
}

/**
 * 190/458: the app was removed on the other side. 100/33: the object is out of
 * reach of this login. An expired login or a wrong parameter has other subcodes.
 */
const accessEnded = (error?: { code?: number; error_subcode?: number }) =>
  (error?.code === 190 && error.error_subcode === 458) || (error?.code === 100 && error.error_subcode === 33)

/** 200: the owner of the ad account does not grant it to this login. */
const noAccess = (error: unknown) => error instanceof MetaAdsError && (error.ended || error.code === 200)

export interface MetaAdsClient {
  base: string
  token: string
  proof: string | null
  /** app_id|secret: reads what the login released (debug_token). */
  appToken?: string | null
}

export function metaAdsClient(app: MetaAppRow, token: string): MetaAdsClient {
  const secret = app.app_secret_encrypted ? decrypt(app.app_secret_encrypted) : null
  return {
    base: appApiBase(app),
    token,
    proof: secret ? crypto.createHmac('sha256', secret).update(token).digest('hex') : null,
    appToken: secret ? `${app.app_id}|${secret}` : null,
  }
}

export async function loadAdsConnection(
  accountId: string,
): Promise<{ connection: AdsConnection; client: MetaAdsClient } | null> {
  const admin = supabaseAdmin()
  const { data, error } = await admin
    .from('meta_ads_connections')
    .select('account_id, platform_app_id, access_token_enc, ad_account_id, ad_account_name, currency')
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const connection = data as AdsConnection
  const { data: app, error: appError } = await admin
    .from('platform_meta_apps')
    .select('*')
    .eq('id', connection.platform_app_id)
    .single()
  if (appError) throw appError
  return {
    connection,
    client: metaAdsClient(app as MetaAppRow, decrypt(connection.access_token_enc)),
  }
}

const MAX_PAGES = 10

export async function graphList<T>(
  client: MetaAdsClient,
  path: string,
  params: Record<string, string>,
): Promise<T[]> {
  const rows: T[] = []
  let after = ''
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: '200', ...params })
    if (client.proof) query.set('appsecret_proof', client.proof)
    if (after) query.set('after', after)
    const res = await fetch(`${client.base}/${path}?${query}`, {
      headers: { Authorization: `Bearer ${client.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    })
    const body = (await res.json().catch(() => ({}))) as {
      data?: T[]
      paging?: { next?: string; cursors?: { after?: string } }
      error?: { message?: string; code?: number; error_subcode?: number }
    }
    if (!res.ok || body.error) {
      throw new MetaAdsError(
        body.error?.message ?? `Erro da Meta: ${res.status}`,
        body.error?.code === 190,
        body.error?.code ?? null,
        accessEnded(body.error),
      )
    }
    rows.push(...(body.data ?? []))
    after = body.paging?.next ? (body.paging.cursors?.after ?? '') : ''
    if (!after) return rows
  }
  throw new MetaAdsError('Há dados demais nesse período. Escolha um período menor.')
}

type AdAccountRow = { id: string; name?: string; currency?: string; account_status?: number }

const ACCOUNT_FIELDS = 'id,name,currency,account_status'

const toAdAccount = (row: AdAccountRow): AdAccount => ({
  id: row.id,
  name: row.name || row.id,
  currency: row.currency || 'BRL',
  ...(row.account_status === undefined ? {} : { status: row.account_status }),
})

/** Permissions of the login and the ad accounts marked in Meta's window. */
async function readGrant(client: MetaAdsClient): Promise<{ scopes: string[]; accountIds: string[] } | null> {
  if (!client.appToken) return null
  try {
    const query = new URLSearchParams({ input_token: client.token })
    const res = await fetch(`${client.base}/debug_token?${query}`, {
      headers: { Authorization: `Bearer ${client.appToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
    const body = (await res.json()) as {
      data?: { scopes?: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] }
    }
    if (!res.ok || !body.data?.scopes) return null
    const accountIds = (body.data.granular_scopes ?? [])
      .filter((item) => item.scope === 'ads_read' || item.scope === 'ads_management')
      .flatMap((item) => item.target_ids ?? [])
      .map((id) => (id.startsWith('act_') ? id : `act_${id}`))
    return { scopes: body.data.scopes, accountIds: [...new Set(accountIds)] }
  } catch {
    return null
  }
}

export async function graphGet<T>(client: MetaAdsClient, path: string, params: Record<string, string>): Promise<T> {
  const query = new URLSearchParams(params)
  if (client.proof) query.set('appsecret_proof', client.proof)
  const res = await fetch(`${client.base}/${path}?${query}`, {
    headers: { Authorization: `Bearer ${client.token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number; error_subcode?: number } }
  if (!res.ok || body.error) {
    throw new MetaAdsError(
      body.error?.message ?? `Erro da Meta: ${res.status}`,
      body.error?.code === 190,
      body.error?.code ?? null,
      accessEnded(body.error),
    )
  }
  return body
}

/** Writes one object. Never repeated here: a lost answer may have worked. */
export async function graphPost<T>(client: MetaAdsClient, path: string, params: Record<string, string>): Promise<T> {
  const form = new URLSearchParams(params)
  if (client.proof) form.set('appsecret_proof', client.proof)
  const res = await fetch(`${client.base}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${client.token}` },
    body: form,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  const body = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; error_user_msg?: string; code?: number }
  }
  if (!res.ok || body.error) {
    const text = [body.error?.message, body.error?.error_user_msg].filter(Boolean).join(' ')
    throw new MetaAdsError(text || `Erro da Meta: ${res.status}`, body.error?.code === 190, body.error?.code ?? null)
  }
  return body
}

/**
 * Reads many objects, each at its own address: Meta turned off `?ids=` in every
 * version on 2026-10-27. What fails is left out; when all fail, the error goes up.
 */
export async function graphGetEach<T>(client: MetaAdsClient, ids: string[], fields: string): Promise<Map<string, T>> {
  const found = new Map<string, T>()
  let failure: unknown
  await mapPool(ids, 10, async (id) => {
    try {
      found.set(id, await graphGet<T>(client, id, { fields }))
    } catch (error) {
      if (error instanceof MetaAdsError && error.expired) throw error
      failure = error
    }
  })
  if (failure && found.size === 0) throw failure
  return found
}

/** Whether this login can change campaigns. Null when Meta does not say. */
export async function readCanManage(client: MetaAdsClient): Promise<boolean | null> {
  const grant = await readGrant(client)
  return grant ? grant.scopes.includes('ads_management') : null
}

export async function readAdAccount(client: MetaAdsClient, id: string): Promise<AdAccount> {
  const row = await graphGet<AdAccountRow>(client, id, { fields: ACCOUNT_FIELDS })
  if (!row.id) throw new MetaAdsError('A Meta não devolveu a conta de anúncios.')
  return toAdAccount(row)
}

/** The number Meta uses for whoever gave this access. Only needed to erase it later. */
export async function readTokenUser(client: MetaAdsClient): Promise<string | null> {
  const me = await graphGet<{ id?: string }>(client, 'me', { fields: 'id' }).catch(() => null)
  return me?.id ?? null
}

/** The business portfolio behind a business login. The name may be hidden. */
export async function readBusiness(client: MetaAdsClient): Promise<{ id: string; name: string | null }> {
  const me = await graphGet<{ id: string; client_business_id?: string }>(client, 'me', {
    fields: 'id,client_business_id',
  })
  if (!me.client_business_id) return { id: me.id, name: null }
  const business = await graphGet<{ name?: string }>(client, me.client_business_id, { fields: 'name' }).catch(
    () => null,
  )
  return { id: me.client_business_id, name: business?.name ?? null }
}

export async function listAdAccounts(client: MetaAdsClient): Promise<AdAccount[]> {
  let rows: AdAccount[] = []
  let failure: unknown = null
  try {
    rows = (await graphList<AdAccountRow>(client, 'me/adaccounts', { fields: ACCOUNT_FIELDS })).map(toAdAccount)
  } catch (error) {
    if (error instanceof MetaAdsError && error.expired) throw error
    failure = error
  }
  if (rows.length === 0) {
    // The business login may refuse the list and still allow each account.
    const grant = await readGrant(client)
    // An empty list alone does not prove the accounts are gone.
    if (!grant && !failure && client.appToken) throw new MetaAdsError('A Meta não confirmou as contas deste login agora.')
    if (grant && !grant.scopes.some((scope) => scope === 'ads_read' || scope === 'ads_management')) {
      throw new MetaAdsError(
        `o login não liberou a permissão ads_read. Ele liberou: ${grant.scopes.join(', ') || 'nenhuma'}. A Meta só libera ads_read para perfis com função no app: entre com um perfil que tenha função, ou adicione este em Funções do app, e conecte de novo.`,
      )
    }
    let refusedAll = false
    if (grant?.accountIds.length) {
      const results = await Promise.allSettled(grant.accountIds.map((id) => readAdAccount(client, id)))
      rows = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
      const refused = results.find((result) => result.status === 'rejected')
      refusedAll = results.every((result) => result.status === 'rejected' && noAccess(result.reason))
      if (rows.length === 0 && refused) failure = refused.reason
    }
    if (rows.length === 0 && failure) {
      const message = failure instanceof Error ? failure.message : 'Falha na Meta.'
      throw new MetaAdsError(
        grant
          ? `${message} (permissões do login: ${grant.scopes.join(', ')}; contas de anúncios marcadas: ${grant.accountIds.length})`
          : message,
        false,
        null,
        refusedAll,
      )
    }
  }
  return rows
}

type Action = { action_type: string; value: string }

export interface InsightRow {
  campaign_id?: string
  campaign_name?: string
  adset_id?: string
  adset_name?: string
  ad_id?: string
  ad_name?: string
  date_start?: string
  spend?: string
  reach?: string
  impressions?: string
  inline_link_clicks?: string
  objective?: string
  region?: string
  actions?: Action[]
  action_values?: Action[]
}

/** The first type present wins: Meta repeats one result under several types. */
function pick(actions: Action[] | undefined, types: string[]): number {
  for (const type of types) {
    const found = actions?.find((action) => action.action_type === type)
    if (found) return Number(found.value) || 0
  }
  return 0
}

export function toMetrics(row: InsightRow | undefined): AdMetrics {
  return {
    spend: Number(row?.spend) || 0,
    reach: Number(row?.reach) || 0,
    impressions: Number(row?.impressions) || 0,
    linkClicks: Number(row?.inline_link_clicks) || 0,
    pageViews: pick(row?.actions, ['omni_landing_page_view', 'landing_page_view']),
    carts: pick(row?.actions, ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart']),
    checkouts: pick(row?.actions, [
      'omni_initiated_checkout',
      'initiate_checkout',
      'offsite_conversion.fb_pixel_initiate_checkout',
    ]),
    conversations: pick(row?.actions, ['onsite_conversion.messaging_conversation_started_7d']),
    leads: pick(row?.actions, ['lead', 'onsite_conversion.lead_grouped']),
    purchases: pick(row?.actions, ['omni_purchase', 'purchase']),
    purchaseValue: pick(row?.action_values, ['omni_purchase', 'purchase']),
  }
}

/** Every day of the range, so days without spend are drawn as zero. */
export function fillDays(since: string, until: string, rows: InsightRow[]) {
  const spend = new Map(rows.map((row) => [row.date_start, Number(row.spend) || 0]))
  const days: { day: string; spend: number }[] = []
  const end = Date.parse(`${until}T00:00:00Z`)
  for (let at = Date.parse(`${since}T00:00:00Z`); at <= end; at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10)
    days.push({ day, spend: spend.get(day) ?? 0 })
  }
  return days
}

export const METRICS = 'spend,reach,impressions,inline_link_clicks,actions,action_values'

export async function loadAdsReport(
  client: MetaAdsClient,
  adAccountId: string,
  since: string,
  until: string,
): Promise<AdsReport> {
  const time_range = JSON.stringify({ since, until })
  const insights = `${adAccountId}/insights`
  const [totals, daily, rows, campaigns] = await Promise.all([
    graphList<InsightRow>(client, insights, { level: 'account', fields: METRICS, time_range }),
    graphList<InsightRow>(client, insights, {
      level: 'account',
      fields: 'spend',
      time_range,
      time_increment: '1',
    }),
    graphList<InsightRow>(client, insights, {
      level: 'campaign',
      fields: `campaign_id,campaign_name,${METRICS}`,
      time_range,
    }),
    graphList<{ id: string; effective_status?: string }>(client, `${adAccountId}/campaigns`, {
      fields: 'id,effective_status',
    }),
  ])
  const status = new Map(campaigns.map((campaign) => [campaign.id, campaign.effective_status ?? '']))
  return {
    totals: toMetrics(totals[0]),
    daily: fillDays(since, until, daily),
    campaigns: rows
      .map((row) => ({
        id: row.campaign_id ?? '',
        name: row.campaign_name ?? '',
        status: status.get(row.campaign_id ?? '') ?? '',
        ...toMetrics(row),
      }))
      .sort((a, b) => b.spend - a.spend),
  }
}

export type AdLevel = 'account' | 'campaign' | 'adset' | 'ad'

export interface AdBudget {
  value: number
  kind: 'daily' | 'lifetime'
}

export interface AdRow extends AdMetrics {
  id: string
  name: string
  status: string
  accountId: string
  campaignId: string
  adsetId: string
  budget: AdBudget | null
  /** Spend of what brought each result, so the cost is not inflated. */
  leadSpend: number
  conversationSpend: number
}

type Entity = {
  id: string
  name?: string
  effective_status?: string
  daily_budget?: string
  lifetime_budget?: string
  campaign_id?: string
  adset_id?: string
}

const ENTITY_FIELDS = {
  campaign: 'id,name,effective_status,daily_budget,lifetime_budget',
  adset: 'id,name,effective_status,daily_budget,lifetime_budget,campaign_id',
  ad: 'id,name,effective_status,campaign_id,adset_id',
}

const INSIGHT_FIELDS = {
  campaign: 'campaign_id,campaign_name',
  adset: 'adset_id,adset_name,campaign_id',
  ad: 'ad_id,ad_name,adset_id,campaign_id',
}

// Meta sends budgets in cents, except in the currencies without cents.
const NO_CENTS = new Set(['CLP', 'COP', 'CRC', 'HUF', 'IDR', 'ISK', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'])

/** How many of Meta's budget units make one of the currency. */
export const budgetUnits = (currency: string) => (NO_CENTS.has(currency) ? 1 : 100)

export function toBudget(entity: Pick<Entity, 'daily_budget' | 'lifetime_budget'> | undefined, currency: string) {
  const cents = budgetUnits(currency)
  const daily = Number(entity?.daily_budget) || 0
  const lifetime = Number(entity?.lifetime_budget) || 0
  if (daily > 0) return { value: daily / cents, kind: 'daily' as const }
  if (lifetime > 0) return { value: lifetime / cents, kind: 'lifetime' as const }
  return null
}

/** Status and budget of what ran. */
async function readEntities(client: MetaAdsClient, ids: string[], fields: string): Promise<Entity[]> {
  try {
    return [...(await graphGetEach<Entity>(client, ids, fields))].map(([id, entity]) => ({ ...entity, id }))
  } catch (error) {
    if (error instanceof MetaAdsError && error.expired) throw error
    // The numbers still matter when the status cannot be read.
    console.error('[meta-ads] status not read:', error)
    return []
  }
}

/** Rows of one ad account in one level. `all` includes what did not run. */
export async function loadAdsLevel(
  client: MetaAdsClient,
  account: { id: string; currency: string },
  level: Exclude<AdLevel, 'account'>,
  range: { since: string; until: string },
  all: boolean,
): Promise<AdRow[]> {
  const [insights, listed] = await Promise.all([
    graphList<InsightRow>(client, `${account.id}/insights`, {
      level,
      fields: `${INSIGHT_FIELDS[level]},${METRICS}`,
      time_range: JSON.stringify(range),
    }),
    all ? graphList<Entity>(client, `${account.id}/${level}s`, { fields: ENTITY_FIELDS[level] }) : [],
  ])
  const entities = new Map(listed.map((entity) => [entity.id, entity]))
  const byId = new Map(insights.map((row) => [row[`${level}_id`] ?? '', row]))
  const missing = [...byId.keys()].filter((id) => id && !entities.has(id))
  for (const entity of await readEntities(client, missing, ENTITY_FIELDS[level])) entities.set(entity.id, entity)

  return [...new Set([...byId.keys(), ...entities.keys()])].map((id) => {
    const row = byId.get(id)
    const entity = entities.get(id)
    const metrics = toMetrics(row)
    return {
      id,
      name: row?.[`${level}_name`] ?? entity?.name ?? id,
      status: entity?.effective_status ?? '',
      accountId: account.id,
      campaignId: level === 'campaign' ? id : (row?.campaign_id ?? entity?.campaign_id ?? ''),
      adsetId: level === 'adset' ? id : level === 'ad' ? (row?.adset_id ?? entity?.adset_id ?? '') : '',
      budget: level === 'ad' ? null : toBudget(entity, account.currency),
      leadSpend: metrics.leads > 0 ? metrics.spend : 0,
      conversationSpend: metrics.conversations > 0 ? metrics.spend : 0,
      ...metrics,
    }
  })
}

/** The account as one row. Its result costs come from the campaign rows. */
export async function loadAdsAccountRow(
  client: MetaAdsClient,
  accountId: string,
  range: { since: string; until: string },
  campaigns: Promise<AdRow[]>,
): Promise<AdRow> {
  const [insights, rows] = await Promise.all([
    graphList<InsightRow>(client, `${accountId}/insights`, {
      level: 'account',
      fields: METRICS,
      time_range: JSON.stringify(range),
    }),
    campaigns,
  ])
  return {
    id: accountId,
    name: '',
    status: '',
    accountId,
    campaignId: '',
    adsetId: '',
    budget: null,
    leadSpend: rows.reduce((sum, row) => sum + row.leadSpend, 0),
    conversationSpend: rows.reduce((sum, row) => sum + row.conversationSpend, 0),
    ...toMetrics(insights[0]),
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Null when the range is not valid. Meta keeps about 37 months. */
export function parseRange(since: string | null, until: string | null) {
  if (!since || !until || !DAY.test(since) || !DAY.test(until)) return null
  const from = Date.parse(`${since}T00:00:00Z`)
  const to = Date.parse(`${until}T00:00:00Z`)
  if (Number.isNaN(from) || Number.isNaN(to) || from > to || to - from > 366 * 86_400_000) return null
  return { since, until }
}
