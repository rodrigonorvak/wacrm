import { NextResponse } from 'next/server'
import { parseAdIds } from '@/lib/ads-overview-server'
import { toErrorResponse } from '@/lib/auth/account'
import { MetaAdsError } from '@/lib/meta-ads'
import { loadPlatformCreatives, requireAdsViewer } from '@/lib/platform-ads'

export const maxDuration = 60

/** Picture (and video, with `video=1`) of ads of one account. */
export async function GET(request: Request) {
  try {
    const viewer = await requireAdsViewer()
    const query = new URL(request.url).searchParams
    const account = query.get('account')
    const adIds = parseAdIds(query.get('ads'))
    if (!account || !adIds) return NextResponse.json({ error: 'Anúncios inválidos.' }, { status: 400 })
    return NextResponse.json({
      creatives: await loadPlatformCreatives(viewer, account, adIds, query.get('video') === '1'),
    })
  } catch (err) {
    if (err instanceof MetaAdsError) {
      console.error('[platform-ads] creatives not read:', err.message)
      return NextResponse.json({ error: err.message }, { status: 502 })
    }
    return toErrorResponse(err)
  }
}
