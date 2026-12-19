import { NextResponse } from 'next/server'
import { loadCreatives, parseAdIds } from '@/lib/ads-overview-server'
import { withCompanyAds } from '@/lib/client-ads'

export const maxDuration = 60

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const adIds = parseAdIds(query.get('ads'))
  if (!adIds) return NextResponse.json({ error: 'Anúncios inválidos.' }, { status: 400 })
  return withCompanyAds(async (_accountId, accounts) => {
    const account = accounts.find((item) => item.id === query.get('account'))
    if (!account) return NextResponse.json({ error: 'Conta de anúncios fora do seu acesso.' }, { status: 403 })
    return { creatives: await loadCreatives(account.open(), account.id, adIds, query.get('video') === '1') }
  })
}
