import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadAdsConnection, MetaAdsError, type MetaAdsClient } from '@/lib/meta-ads'

export interface ClientAds {
  accountId: string
  client: MetaAdsClient
  adAccount: { id: string; currency: string }
}

/** Ads routes of a company: its administrators, and the ad account it chose. */
export async function withClientAds(run: (ads: ClientAds) => Promise<object | NextResponse>) {
  try {
    const { accountId } = await requireRole('admin')
    const loaded = await loadAdsConnection(accountId)
    const id = loaded?.connection.ad_account_id
    if (!loaded || !id) return NextResponse.json({ error: 'Escolha uma conta de anúncios.' }, { status: 404 })
    const answer = await run({
      accountId,
      client: loaded.client,
      adAccount: { id, currency: loaded.connection.currency || 'BRL' },
    })
    return answer instanceof NextResponse ? answer : NextResponse.json(answer)
  } catch (err) {
    if (err instanceof MetaAdsError) {
      return NextResponse.json({ error: err.message, reconnect: err.expired }, { status: 502 })
    }
    return toErrorResponse(err)
  }
}
