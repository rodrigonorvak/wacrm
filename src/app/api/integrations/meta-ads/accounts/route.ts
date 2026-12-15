import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { listAdAccounts, loadAdsConnection, MetaAdsError } from '@/lib/meta-ads'

/** Ad accounts released in the Facebook login. */
export async function GET() {
  try {
    const { accountId } = await requireRole('admin')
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
