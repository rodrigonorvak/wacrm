import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { parseRange, type AdLevel } from '@/lib/meta-ads'
import { loadPlatformReport, requireAdsViewer } from '@/lib/platform-ads'

export const maxDuration = 60

const LEVELS: AdLevel[] = ['account', 'campaign', 'adset', 'ad']
/** The screen asks in blocks, so 100 accounts do not hold one request. */
const MAX_ACCOUNTS = 20

/** Numbers of the chosen accounts in one level, read from Meta. */
export async function GET(request: Request) {
  try {
    const viewer = await requireAdsViewer()
    const query = new URL(request.url).searchParams
    const range = parseRange(query.get('since'), query.get('until'))
    if (!range) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
    const level = LEVELS.find((item) => item === query.get('level'))
    if (!level) return NextResponse.json({ error: 'Nível inválido.' }, { status: 400 })
    const accountIds = [...new Set((query.get('accounts') ?? '').split(',').filter(Boolean))]
    if (accountIds.length === 0 || accountIds.length > MAX_ACCOUNTS) {
      return NextResponse.json({ error: `Peça de 1 a ${MAX_ACCOUNTS} contas por vez.` }, { status: 400 })
    }
    const accounts = await loadPlatformReport(viewer, {
      accountIds,
      level,
      range,
      all: query.get('all') === '1',
      refresh: query.get('refresh') === '1',
    })
    return NextResponse.json({ accounts })
  } catch (err) {
    return toErrorResponse(err)
  }
}
