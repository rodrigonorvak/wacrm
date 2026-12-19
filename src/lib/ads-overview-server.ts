import { supabaseAdmin } from '@/lib/flows/admin-client'
import type { AccountOverview, AdCreative, CrmDeal, OverviewAd, OverviewRegion } from '@/lib/ads-overview'
import { ufOfPhone, ufOfRegion } from '@/lib/brazil-states'
import { graphGet, graphGetEach, graphList, MetaAdsError, METRICS, toMetrics, type InsightRow, type MetaAdsClient } from '@/lib/meta-ads'
import { isPaidStageName } from '@/lib/pipelines/paid-stage'

type Range = { since: string; until: string }

const chunk = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))

async function loadRegions(client: MetaAdsClient, adAccountId: string, range: Range): Promise<OverviewRegion[]> {
  const rows = await graphList<InsightRow>(client, `${adAccountId}/insights`, {
    level: 'campaign',
    fields: 'campaign_id,spend,impressions,inline_link_clicks',
    breakdowns: 'region',
    time_range: JSON.stringify(range),
    limit: '500',
  })
  return rows.map((row) => ({
    uf: ufOfRegion(row.region),
    campaignId: row.campaign_id ?? '',
    spend: Number(row.spend) || 0,
    impressions: Number(row.impressions) || 0,
    linkClicks: Number(row.inline_link_clicks) || 0,
  }))
}

interface Origin {
  ad_id: string
  contact_id: string
  deal_id: string | null
  captured_at: string
}

const STEP_OF_STAGE: Record<string, number> = { qualified: 1, schedule: 2, purchase: 3 }
const STEPS = ['lead', 'qualified', 'scheduled', 'sale'] as const

/** Leads that came from these ads in the period, and how far each one went. */
async function loadCrmDeals(adIds: string[], crmAccountId: string | null, range: Range): Promise<CrmDeal[]> {
  if (adIds.length === 0) return []
  const admin = supabaseAdmin()
  const origins: Origin[] = []
  for (const ids of chunk(adIds, 100)) {
    let query = admin
      .from('lead_origins')
      .select('ad_id, contact_id, deal_id, captured_at')
      .in('ad_id', ids)
      .gte('captured_at', `${range.since}T00:00:00-03:00`)
      .lte('captured_at', `${range.until}T23:59:59.999-03:00`)
      .order('captured_at', { ascending: false })
      .limit(1000)
    if (crmAccountId) query = query.eq('account_id', crmAccountId)
    const { data, error } = await query
    if (error) throw error
    origins.push(...((data ?? []) as Origin[]))
  }
  // The last ad the person clicked gets the lead.
  origins.sort((a, b) => b.captured_at.localeCompare(a.captured_at))
  const byContact = new Map<string, Origin>()
  for (const origin of origins) if (!byContact.has(origin.contact_id)) byContact.set(origin.contact_id, origin)
  const contactIds = [...byContact.keys()]

  type Stage = { stage_type: string | null; name: string } | null
  type DealRow = { id: string; contact_id: string; value: number | string | null; created_at: string; stage: Stage }
  const deals: DealRow[] = []
  const history: { deal_id: string; to_stage_name: string; stage: Stage }[] = []
  const phones = new Map<string, string | null>()
  for (const ids of chunk(contactIds, 100)) {
    const [dealRows, contactRows] = await Promise.all([
      admin
        .from('deals')
        .select('id, contact_id, value, created_at, stage:pipeline_stages(stage_type, name)')
        .in('contact_id', ids)
        .order('created_at', { ascending: false }),
      admin.from('contacts').select('id, phone').in('id', ids),
    ])
    const error = dealRows.error ?? contactRows.error
    if (error) throw error
    deals.push(...((dealRows.data ?? []) as unknown as DealRow[]))
    for (const contact of contactRows.data ?? []) phones.set(contact.id as string, contact.phone as string | null)
  }

  // The card of this click, or the newest one made from that day on.
  const dealOf = new Map<string, DealRow>()
  for (const [contactId, origin] of byContact) {
    const own = deals.filter((deal) => deal.contact_id === contactId)
    const found =
      own.find((deal) => deal.id === origin.deal_id) ??
      own.find((deal) => Date.parse(deal.created_at) >= Date.parse(origin.captured_at) - 86_400_000)
    if (found) dealOf.set(contactId, found)
  }
  for (const ids of chunk([...dealOf.values()].map((deal) => deal.id), 100)) {
    const { data, error } = await admin
      .from('deal_stage_history')
      .select('deal_id, to_stage_name, stage:pipeline_stages!deal_stage_history_to_stage_id_fkey(stage_type, name)')
      .in('deal_id', ids)
    if (error) throw error
    history.push(...((data ?? []) as unknown as typeof history))
  }

  const rank = (stage: Stage, name = '') =>
    isPaidStageName(stage?.name ?? name) ? 3 : (STEP_OF_STAGE[stage?.stage_type ?? ''] ?? 0)
  const best = new Map<string, number>()
  for (const move of history) {
    // A sale that went back to another stage is no longer a sale.
    const step = Math.min(2, rank(move.stage, move.to_stage_name))
    best.set(move.deal_id, Math.max(best.get(move.deal_id) ?? 0, step))
  }
  return [...byContact].map(([contactId, origin]) => {
    const deal = dealOf.get(contactId)
    const step = deal ? Math.max(rank(deal.stage), best.get(deal.id) ?? 0) : 0
    return {
      adId: origin.ad_id,
      step: STEPS[step],
      value: Number(deal?.value) || 0,
      uf: ufOfPhone(phones.get(contactId)),
    }
  })
}

export async function loadAccountOverview(
  client: MetaAdsClient,
  /** `anyCrm`: also looks for the leads when no client is tied to the ad account. */
  account: { id: string; crmAccountId: string | null; anyCrm?: boolean },
  range: Range,
): Promise<AccountOverview> {
  const [insights, regions] = await Promise.all([
    graphList<InsightRow>(client, `${account.id}/insights`, {
      level: 'ad',
      fields: `ad_id,ad_name,campaign_id,campaign_name,objective,${METRICS}`,
      time_range: JSON.stringify(range),
    }),
    // The map is worth less than the rest: without it the screen still opens.
    loadRegions(client, account.id, range).catch((error: unknown) => {
      if (error instanceof MetaAdsError && error.expired) throw error
      return null
    }),
  ])
  const ads = insights.map(
    (row): OverviewAd => ({
      id: row.ad_id ?? '',
      name: row.ad_name ?? '',
      campaignId: row.campaign_id ?? '',
      campaignName: row.campaign_name ?? '',
      objective: row.objective ?? '',
      ...toMetrics(row),
    }),
  )
  const adIds = ads.map((ad) => ad.id).filter(Boolean)
  const found =
    account.crmAccountId || account.anyCrm
      ? await loadCrmDeals(adIds, account.crmAccountId, range).catch((error: unknown) => {
          console.error('[ads-overview] CRM leads not read:', error)
          return null
        })
      : null
  return {
    id: account.id,
    ads,
    regions: regions ?? [],
    ...(regions ? {} : { regionsFailed: true }),
    crm: found && (account.crmAccountId || found.length > 0) ? found : null,
    updatedAt: Date.now(),
  }
}

interface RawCreative {
  thumbnail_url?: string
  image_url?: string
  video_id?: string
  object_story_spec?: {
    link_data?: { picture?: string; child_attachments?: { picture?: string; video_id?: string }[] }
    video_data?: { video_id?: string; image_url?: string }
  }
  asset_feed_spec?: { videos?: { video_id?: string; thumbnail_url?: string }[] }
}

/** Meta answers with an iframe tag; only its own address is kept. */
export function previewAddress(body: string | undefined): string | null {
  const address = body?.match(/src="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&')
  return address && /^https:\/\/(?:www|business)\.facebook\.com\//.test(address) ? address : null
}

export function readCreative(adId: string, creative: RawCreative | undefined) {
  const story = creative?.object_story_spec
  const cards = story?.link_data?.child_attachments ?? []
  const feedVideo = creative?.asset_feed_spec?.videos?.[0]
  // The file of the ad account comes first: the one of the Page asks for more permissions.
  const videoIds = [
    ...new Set([story?.video_data?.video_id, feedVideo?.video_id, creative?.video_id].filter((id) => id !== undefined)),
  ]
  const kind: AdCreative['kind'] = cards.length > 1 ? 'carousel' : videoIds.length > 0 ? 'video' : 'image'
  const image =
    (kind === 'carousel'
      ? cards[0].picture
      : kind === 'video'
        ? (story?.video_data?.image_url ?? feedVideo?.thumbnail_url)
        : (creative?.image_url ?? story?.link_data?.picture)) ?? creative?.thumbnail_url
  return { adId, kind, image: image ?? null, cards: cards.length, videoIds: kind === 'video' ? videoIds : [] }
}

/** The real picture of each ad and, when asked, what plays its video. */
export async function loadCreatives(
  client: MetaAdsClient,
  adAccountId: string,
  adIds: string[],
  withVideo: boolean,
): Promise<AdCreative[]> {
  type VideoFile = { source?: string; length?: number }
  type Ad = { account_id?: string; creative?: RawCreative }
  const basic = 'thumbnail_url,image_url,video_id'
  const read = (ids: string[], fields: string) =>
    graphGetEach<Ad>(client, ids, `account_id,creative.thumbnail_width(720).thumbnail_height(900){${fields}}`)
  const found = await read(adIds, `${basic},object_story_spec,asset_feed_spec`).catch((error: unknown) => {
    if (error instanceof MetaAdsError && error.expired) throw error
    return new Map<string, Ad>()
  })
  // Meta refuses the whole ad when one of the fields is not allowed.
  const refused = adIds.filter((id) => !found.has(id))
  if (refused.length > 0) for (const [id, ad] of await read(refused, basic)) found.set(id, ad)
  return Promise.all(
    adIds
      // The token opens the whole portfolio, so each ad is checked.
      .filter((id) => `act_${found.get(id)?.account_id}` === adAccountId)
      .map(async (id): Promise<AdCreative> => {
        const { videoIds, ...creative } = readCreative(id, found.get(id)?.creative)
        if (!withVideo || videoIds.length === 0) return { ...creative, video: null, preview: null, seconds: null }
        let file: VideoFile | null = null
        for (const videoId of videoIds) {
          const answer: VideoFile | null = await graphGet<VideoFile>(client, videoId, {
            fields: 'source,length',
          }).catch(() => null)
          file = answer ?? file
          if (file?.source) break
        }
        const preview = file?.source
          ? null
          : await graphGet<{ data?: { body?: string }[] }>(client, `${id}/previews`, {
              ad_format: 'MOBILE_FEED_STANDARD',
            })
              .then((answer) => previewAddress(answer.data?.[0]?.body))
              .catch(() => null)
        return { ...creative, video: file?.source ?? null, preview, seconds: file?.length ?? null }
      }),
  )
}

/** Something on now, or money spent in the last 7 days. */
export async function hasRunningAds(client: MetaAdsClient, adAccountId: string): Promise<boolean> {
  const on = await graphGet<{ data?: unknown[] }>(client, `${adAccountId}/ads`, {
    fields: 'id',
    effective_status: '["ACTIVE"]',
    limit: '1',
  })
  if (on.data?.length) return true
  const spent = await graphGet<{ data?: { spend?: string }[] }>(client, `${adAccountId}/insights`, {
    fields: 'spend',
    date_preset: 'last_7d',
  })
  return Number(spent.data?.[0]?.spend) > 0
}

const AD_ID = /^\d{5,25}$/

/** Null when the list is empty, too long or has something that is not an ad id. */
export function parseAdIds(value: string | null): string[] | null {
  const ids = [...new Set((value ?? '').split(',').filter(Boolean))]
  return ids.length > 0 && ids.length <= 50 && ids.every((id) => AD_ID.test(id)) ? ids : null
}
