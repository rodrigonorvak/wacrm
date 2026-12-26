import { NextResponse } from 'next/server'
import { readMetaCallback, receiveMetaRequest } from '@/lib/meta-data-requests'
import { loadPlatformAppSecrets } from '@/lib/whatsapp/platform-app'

export const dynamic = 'force-dynamic'

/** Meta calls this when someone asks to erase the data this app received. */
export async function POST(request: Request) {
  const call = await readMetaCallback(request, loadPlatformAppSecrets)
  if (!call) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  try {
    const { code } = await receiveMetaRequest('deletion', call.signed, call.userId)
    return NextResponse.json({
      url: `${new URL(request.url).origin}/exclusao-de-dados?codigo=${code}`,
      confirmation_code: code,
    })
  } catch (error) {
    console.error('[meta] deletion request failed:', (error as { message?: string })?.message ?? error)
    return NextResponse.json({ error: 'not_stored' }, { status: 500 })
  }
}
