import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { explainInstagramError, InstagramApiError } from '@/lib/instagram/api'
import { loadInstagramConnection, markReconnect } from '@/lib/instagram/connection'
import { listInstagramStories } from '@/lib/instagram/posts'
import { decrypt } from '@/lib/whatsapp/encryption'

/** Stories on air in the connected profile, to choose the one a flow answers. */
export async function GET() {
  let account
  try {
    account = await requireRole('agent')
  } catch (error) {
    return toErrorResponse(error)
  }
  const connection = await loadInstagramConnection(account.accountId)
  if (connection?.status !== 'connected' || !connection.external_account_id) {
    return NextResponse.json({ error: 'Conecte o Instagram em Configurações → Plugins para ver os stories.' }, { status: 409 })
  }
  try {
    const stories = await listInstagramStories(connection.external_account_id, decrypt(connection.access_token_enc))
    return NextResponse.json({ stories }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof InstagramApiError && error.needsReconnect) await markReconnect(connection.id, error)
    return NextResponse.json({ error: explainInstagramError(error) }, { status: 502 })
  }
}
