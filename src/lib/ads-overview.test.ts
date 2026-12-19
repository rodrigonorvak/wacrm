import { describe, expect, it, vi } from 'vitest'
import {
  buildOverview,
  joinAds,
  kindOf,
  kindsOf,
  type AccountOverview,
  type CrmDeal,
  type OverviewAd,
} from './ads-overview'
import { loadCreatives, parseAdIds, previewAddress, readCreative } from './ads-overview-server'
import { levelOf, mainResult, openStep, selectionOf } from './ads-trail'
import { ufOfPhone, ufOfRegion, UFS } from './brazil-states'
import type { AdRow } from './meta-ads'

const ad = (over: Partial<OverviewAd>): OverviewAd => ({
  id: 'a1',
  name: 'Anúncio 1',
  campaignId: 'c1',
  campaignName: 'Campanha 1',
  objective: 'OUTCOME_ENGAGEMENT',
  spend: 100,
  reach: 0,
  impressions: 1000,
  linkClicks: 20,
  pageViews: 0,
  carts: 0,
  checkouts: 0,
  conversations: 10,
  leads: 0,
  purchases: 0,
  purchaseValue: 0,
  ...over,
})
const report = (over: Partial<AccountOverview>): AccountOverview => ({
  id: 'act_1',
  ads: [ad({})],
  regions: [],
  crm: null,
  updatedAt: 0,
  ...over,
})
const deal = (over: Partial<CrmDeal>): CrmDeal => ({ adId: 'a1', step: 'lead', value: 0, uf: null, ...over })
const none = { conversations: 0, leads: 0, purchases: 0, carts: 0, checkouts: 0 }

describe('kind of campaign', () => {
  it('follows what the campaign brought', () => {
    expect(kindOf({ ...none, conversations: 3 })).toBe('messages')
    // The CRM sends the sales of chats back to Meta as purchases.
    expect(kindOf({ ...none, conversations: 3, purchases: 1 })).toBe('messages')
    expect(kindOf({ ...none, conversations: 1, carts: 9, purchases: 2 })).toBe('sales')
    expect(kindOf({ ...none, leads: 2 })).toBe('form')
  })
  it('without results, follows the objective', () => {
    expect(kindOf(none, 'OUTCOME_LEADS')).toBe('form')
    expect(kindOf(none, 'MESSAGES')).toBe('messages')
    expect(kindOf(none, 'OUTCOME_SALES')).toBe('sales')
  })
  it('is one for the whole campaign, and the biggest spend opens first', () => {
    const ads = joinAds([
      report({
        ads: [
          ad({}),
          ad({ id: 'a2', conversations: 0 }),
          ad({ id: 'a3', campaignId: 'c2', conversations: 0, purchases: 1, checkouts: 2, spend: 900 }),
        ],
      }),
    ])
    expect(ads.map((item) => item.kind)).toEqual(['messages', 'messages', 'sales'])
    expect(kindsOf(ads)).toEqual(['sales', 'messages'])
  })
})

describe('overview', () => {
  const build = (reports: AccountOverview[], options = {}) => buildOverview(reports, joinAds(reports), 'messages', options)

  it('fills the funnel with how far each lead went', () => {
    const overview = build([
      report({
        crm: [
          deal({}),
          deal({ step: 'qualified' }),
          deal({ step: 'sale', value: 500, uf: 'SP' }),
          deal({ adId: 'other', step: 'sale', value: 999, uf: 'RJ' }),
        ],
      }),
    ])
    expect(overview.funnel).toEqual([1000, 20, 10, 2, 1, 1])
    expect(overview.revenue).toBe(500)
    expect(overview.regions).toEqual({ SP: { spend: 0, linkClicks: 0, impressions: 0, sales: 1 } })
    expect(overview.hasCrm).toBe(true)
  })

  it('a chosen campaign filters everything but the list of campaigns', () => {
    const regions = [
      { uf: 'SP', campaignId: 'c1', spend: 60, impressions: 10, linkClicks: 1 },
      { uf: 'SP', campaignId: 'c2', spend: 40, impressions: 10, linkClicks: 1 },
      { uf: null, campaignId: 'c1', spend: 5, impressions: 1, linkClicks: 0 },
    ]
    const reports = [report({ ads: [ad({}), ad({ id: 'a2', campaignId: 'c2', spend: 40 })], regions })]
    const overview = build(reports, { campaignId: 'c2' })
    expect(overview.spend).toBe(40)
    expect(overview.regions.SP.spend).toBe(40)
    expect(overview.campaigns.map((item) => item.id)).toEqual(['c1', 'c2'])
  })

  it('groups accounts of the same company', () => {
    const reports = [report({}), report({ id: 'act_2', ads: [ad({ id: 'b', campaignId: 'c9', spend: 50 })] })]
    const overview = build(reports, { companyOf: () => 'Loja' })
    expect(overview.companies).toMatchObject([{ id: 'Loja', spend: 150, results: 20 }])
  })
})

describe('podium', () => {
  const podium = (ads: OverviewAd[], crm: CrmDeal[] | null = null) => {
    const reports = [report({ ads, crm })]
    return buildOverview(reports, joinAds(reports), 'messages').podium
  }
  it('joins the copies of a creative and leaves out who barely ran', () => {
    const result = podium([
      ad({ id: 'a1', name: 'Dentes', spend: 10, conversations: 5 }),
      ad({ id: 'a2', name: 'Dentes – Cópia 2', spend: 90, conversations: 6 }),
      ad({ id: 'a3', name: 'Sorriso', conversations: 8 }),
      ad({ id: 'a4', name: 'Sorte', impressions: 10, linkClicks: 5, conversations: 1 }),
      ad({ id: 'a5', name: 'Sem conversa', conversations: 0 }),
    ])
    expect(result.map((entry) => [entry.adId, entry.results])).toEqual([
      ['a2', 11],
      ['a3', 8],
    ])
  })
  it('sales in the CRM beat more chats', () => {
    const ads = [ad({ id: 'a1', name: 'A', conversations: 10 }), ad({ id: 'a2', name: 'B', conversations: 8 })]
    expect(podium(ads)[0].adId).toBe('a1')
    expect(podium(ads, [deal({ adId: 'a2', step: 'sale' })])[0].adId).toBe('a2')
  })
})

describe('states', () => {
  it('reads the names Meta writes', () => {
    expect(ufOfRegion('São Paulo (state)')).toBe('SP')
    expect(ufOfRegion('Federal District')).toBe('DF')
    expect(ufOfRegion('Ceará')).toBe('CE')
    expect(ufOfRegion('Unknown')).toBeNull()
    expect(UFS).toHaveLength(27)
  })
  it('reads the area code with or without the 55', () => {
    expect(ufOfPhone('5511988887777')).toBe('SP')
    expect(ufOfPhone('+55 (55) 98888-7777')).toBe('RS')
    expect(ufOfPhone('55988887777')).toBe('RS')
    expect(ufOfPhone('351912345678')).toBeNull()
    expect(ufOfPhone(null)).toBeNull()
  })
})

describe('creatives', () => {
  it('knows what it is and which picture to show', () => {
    expect(readCreative('1', { image_url: 'big', thumbnail_url: 'small' })).toMatchObject({ kind: 'image', image: 'big' })
    expect(
      readCreative('1', { thumbnail_url: 't', object_story_spec: { video_data: { video_id: '9', image_url: 'cover' } } }),
    ).toMatchObject({ kind: 'video', image: 'cover', videoIds: ['9'] })
    expect(
      readCreative('1', {
        thumbnail_url: 't',
        object_story_spec: { link_data: { child_attachments: [{ picture: 'p1' }, { picture: 'p2' }] } },
      }),
    ).toMatchObject({ kind: 'carousel', cards: 2, image: 'p1', videoIds: [] })
  })
  it('only opens previews of Facebook itself', () => {
    expect(previewAddress('<iframe src="https://www.facebook.com/ads/api/preview_iframe.php?a=1&amp;b=2">')).toBe(
      'https://www.facebook.com/ads/api/preview_iframe.php?a=1&b=2',
    )
    expect(previewAddress('<iframe src="https://evil.com/www.facebook.com/">')).toBeNull()
  })
  it('reads each ad at its own address and gives up only the refused fields', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input)
      const id = url.pathname.split('/').pop()!
      const fields = url.searchParams.get('fields')!
      asked.push(id)
      expect(url.searchParams.has('ids')).toBe(false)
      const answer =
        id === '222' && fields.includes('object_story_spec')
          ? { error: { message: 'Permissions error', code: 200 } }
          : id === 'page-file'
            ? { source: 'https://video', length: 8 }
            : id === 'account-file'
              ? { error: { message: 'no', code: 10 } }
              : {
                  account_id: id === '333' ? '9' : '1',
                  creative: {
                    thumbnail_url: `t${id}`,
                    ...(id === '111' && {
                      video_id: 'page-file',
                      object_story_spec: { video_data: { video_id: 'account-file', image_url: 'cover' } },
                    }),
                  },
                }
      return new Response(JSON.stringify(answer), { status: 'error' in answer ? 400 : 200 })
    })
    const client = { base: 'https://graph.test/v25.0', token: 't', proof: null, appToken: null }
    const creatives = await loadCreatives(client, 'act_1', ['111', '222', '333'], true)
    vi.unstubAllGlobals()
    expect(creatives).toEqual([
      { adId: '111', kind: 'video', image: 'cover', cards: 0, video: 'https://video', preview: null, seconds: 8 },
      { adId: '222', kind: 'image', image: 't222', cards: 0, video: null, preview: null, seconds: null },
    ])
    expect(asked.filter((id) => id === '222')).toHaveLength(2)
  })
  it('refuses ids that are not of ads', () => {
    expect(parseAdIds('12345,12345,67890')).toEqual(['12345', '67890'])
    expect(parseAdIds('12345,../me')).toBeNull()
    expect(parseAdIds('')).toBeNull()
  })
})

describe('path on the phone', () => {
  const row = (id: string) => ({ id, name: id, accountId: 'act_1' }) as AdRow
  it('goes from the account to the ads and back', () => {
    const inAccount = openStep([], 'account', row('act_1'))
    const inCampaign = openStep(inAccount, 'campaign', row('c1'))
    expect(levelOf([], 'campaign')).toBe('campaign')
    expect(levelOf(inAccount, 'account')).toBe('campaign')
    expect(levelOf(openStep(inCampaign, 'adset', row('s1')), 'account')).toBe('ad')
    expect(selectionOf(inCampaign)).toEqual({ account: ['act_1'], campaign: ['c1'], adset: [] })
    expect(selectionOf([])).toEqual({ account: [], campaign: [], adset: [] })
  })
  it('shows clicks when there is no result', () => {
    const numbers = { ...ad({ conversations: 0 }), leadSpend: 0, conversationSpend: 0 }
    expect(mainResult(numbers)).toMatchObject({ one: 'clique', cost: 5 })
    expect(mainResult({ ...numbers, leads: 2, leadSpend: 50 })).toMatchObject({ one: 'lead', cost: 25 })
  })
})
