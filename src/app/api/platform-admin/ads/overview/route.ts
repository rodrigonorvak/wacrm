import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { parseRange } from '@/lib/meta-ads'
import { loadPlatformOverview, requireAdsViewer } from '@/lib/platform-ads'

export const maxDuration = 60

const MAX_ACCOUNTS = 10

/** Funnel, creatives, states and CRM sales of the chosen accounts. */
export async function GET(request: Request) {
  try {
    const viewer = await requireAdsViewer()
    const query = new URL(request.url).searchParams
    const range = parseRange(query.get('since'), query.get('until'))
    if (!range) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
    const accountIds = [...new Set((query.get('accounts') ?? '').split(',').filter(Boolean))]
    if (accountIds.length === 0 || accountIds.length > MAX_ACCOUNTS) {
      return NextResponse.json({ error: `Peça de 1 a ${MAX_ACCOUNTS} contas por vez.` }, { status: 400 })
    }
    return NextResponse.json({
      accounts: await loadPlatformOverview(viewer, accountIds, range, query.get('refresh') === '1'),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
