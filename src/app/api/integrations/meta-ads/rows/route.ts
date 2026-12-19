import { NextResponse } from 'next/server'
import { withClientAds } from '@/lib/client-ads'
import { loadAdsLevel, parseRange } from '@/lib/meta-ads'
import { cachedRows } from '@/lib/platform-ads'

export const maxDuration = 60

const LEVELS = ['campaign', 'adset', 'ad'] as const

/** Campaigns, ad sets or ads of the company's own ad account. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const range = parseRange(query.get('since'), query.get('until'))
  const level = LEVELS.find((item) => item === query.get('level'))
  if (!range || !level) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
  return withClientAds(async ({ accountId, client, adAccount }) => {
    const key = ['client-rows', accountId, adAccount.id, level, range.since, range.until].join('|')
    return {
      rows: await cachedRows(key, query.get('refresh') === '1', () =>
        loadAdsLevel(client, adAccount, level, range, false),
      ).rows,
    }
  })
}
