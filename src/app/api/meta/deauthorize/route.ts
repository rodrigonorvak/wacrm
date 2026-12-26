import { NextResponse } from 'next/server'
import { readMetaCallback, receiveMetaRequest } from '@/lib/meta-data-requests'
import { loadPlatformAppSecrets } from '@/lib/whatsapp/platform-app'

export const dynamic = 'force-dynamic'

/** Meta calls this when someone removes the app: the access we kept is erased. */
export async function POST(request: Request) {
  const call = await readMetaCallback(request, loadPlatformAppSecrets)
  if (!call) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  try {
    await receiveMetaRequest('deauthorize', call.signed, call.userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[meta] deauthorize failed:', (error as { message?: string })?.message ?? error)
    return NextResponse.json({ error: 'not_stored' }, { status: 500 })
  }
}
