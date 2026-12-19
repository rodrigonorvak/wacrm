import { NextResponse } from 'next/server'
import { loadCreatives, parseAdIds } from '@/lib/ads-overview-server'
import { withClientAds } from '@/lib/client-ads'

export const maxDuration = 60

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const adIds = parseAdIds(query.get('ads'))
  if (!adIds) return NextResponse.json({ error: 'Anúncios inválidos.' }, { status: 400 })
  return withClientAds(async ({ client, adAccount }) => ({
    creatives: await loadCreatives(client, adAccount.id, adIds, query.get('video') === '1'),
  }))
}
