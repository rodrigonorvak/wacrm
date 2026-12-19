import { NextResponse } from 'next/server'
import { loadAccountOverview } from '@/lib/ads-overview-server'
import { withClientAds } from '@/lib/client-ads'
import { parseRange } from '@/lib/meta-ads'
import { cachedRows } from '@/lib/platform-ads'

export const maxDuration = 60

/** Funnel, creatives, states and sales of the company's own ad account. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const range = parseRange(query.get('since'), query.get('until'))
  if (!range) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
  return withClientAds(async ({ accountId, client, adAccount }) => {
    const key = ['client-overview', accountId, adAccount.id, range.since, range.until].join('|')
    const entry = cachedRows(key, query.get('refresh') === '1', () =>
      loadAccountOverview(client, { id: adAccount.id, crmAccountId: accountId }, range),
    )
    return { account: { ...(await entry.rows), updatedAt: entry.at }, currency: adAccount.currency }
  })
}
