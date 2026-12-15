import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadAdsConnection, loadAdsReport, MetaAdsError, parseRange } from '@/lib/meta-ads'

export const maxDuration = 60

/** Campaign metrics read live from Meta. Dates follow the ad account's time zone. */
export async function GET(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const query = new URL(request.url).searchParams
    const range = parseRange(query.get('since'), query.get('until'))
    if (!range) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
    const loaded = await loadAdsConnection(accountId)
    if (!loaded?.connection.ad_account_id) {
      return NextResponse.json({ error: 'Escolha uma conta de anúncios.' }, { status: 404 })
    }
    const report = await loadAdsReport(
      loaded.client,
      loaded.connection.ad_account_id,
      range.since,
      range.until,
    )
    return NextResponse.json(report)
  } catch (err) {
    if (err instanceof MetaAdsError) {
      return NextResponse.json({ error: err.message, reconnect: err.expired }, { status: 502 })
    }
    return toErrorResponse(err)
  }
}
