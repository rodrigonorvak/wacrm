import crypto from 'crypto'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { MetaAppRow } from '@/lib/meta-apps'
import { appApiBase } from '@/lib/whatsapp/platform-app'

export interface AdAccount {
  id: string
  name: string
  currency: string
}

export interface AdMetrics {
  spend: number
  reach: number
  impressions: number
  linkClicks: number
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
  ) {
    super(message)
  }
}

export interface MetaAdsClient {
  base: string
  token: string
  proof: string | null
}

export function metaAdsClient(app: MetaAppRow, token: string): MetaAdsClient {
  const secret = app.app_secret_encrypted ? decrypt(app.app_secret_encrypted) : null
  return {
    base: appApiBase(app),
    token,
    proof: secret ? crypto.createHmac('sha256', secret).update(token).digest('hex') : null,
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

async function graphList<T>(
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
      error?: { message?: string; code?: number }
    }
    if (!res.ok || body.error) {
      throw new MetaAdsError(
        body.error?.message ?? `Meta API error: ${res.status}`,
        body.error?.code === 190,
      )
    }
    rows.push(...(body.data ?? []))
    after = body.paging?.next ? (body.paging.cursors?.after ?? '') : ''
    if (!after) return rows
  }
  throw new MetaAdsError('Há dados demais nesse período. Escolha um período menor.')
}

export async function listAdAccounts(client: MetaAdsClient): Promise<AdAccount[]> {
  const rows = await graphList<{ id: string; name?: string; currency?: string }>(
    client,
    'me/adaccounts',
    { fields: 'id,name,currency' },
  )
  return rows.map((row) => ({ id: row.id, name: row.name || row.id, currency: row.currency || 'BRL' }))
}

type Action = { action_type: string; value: string }

export interface InsightRow {
  campaign_id?: string
  campaign_name?: string
  date_start?: string
  spend?: string
  reach?: string
  impressions?: string
  inline_link_clicks?: string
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

const METRICS = 'spend,reach,impressions,inline_link_clicks,actions,action_values'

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

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Null when the range is not valid. Meta keeps about 37 months. */
export function parseRange(since: string | null, until: string | null) {
  if (!since || !until || !DAY.test(since) || !DAY.test(until)) return null
  const from = Date.parse(`${since}T00:00:00Z`)
  const to = Date.parse(`${until}T00:00:00Z`)
  if (Number.isNaN(from) || Number.isNaN(to) || from > to || to - from > 366 * 86_400_000) return null
  return { since, until }
}
