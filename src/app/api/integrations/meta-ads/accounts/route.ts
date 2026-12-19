import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { requireIntegrationAccess } from '@/lib/auth/integration-access'
import { listAdAccounts, loadAdsConnection, MetaAdsError } from '@/lib/meta-ads'

/** Ad accounts released in the Facebook login. */
export async function GET(request: Request) {
  try {
    const { accountId } = await requireIntegrationAccess(request)
    const loaded = await loadAdsConnection(accountId)
    if (!loaded) return NextResponse.json({ accounts: [] })
    return NextResponse.json({ accounts: await listAdAccounts(loaded.client) })
  } catch (err) {
    if (err instanceof MetaAdsError) {
      return NextResponse.json({ error: err.message, reconnect: err.expired }, { status: 502 })
    }
    return toErrorResponse(err)
  }
}
