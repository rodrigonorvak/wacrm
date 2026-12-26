import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { explainInstagramError, instagramRequest, InstagramApiError } from '@/lib/instagram/api'
import { listInstagramPosts } from '@/lib/instagram/comments'
import { loadInstagramConnection, markReconnect } from '@/lib/instagram/connection'
import { decrypt } from '@/lib/whatsapp/encryption'

/** Posts of the connected profile, to choose where a flow listens to comments. */
export async function GET(request: Request) {
  let account
  try {
    account = await requireRole('agent')
  } catch (error) {
    return toErrorResponse(error)
  }
  const connection = await loadInstagramConnection(account.accountId)
  if (connection?.status !== 'connected' || !connection.external_account_id) {
    return NextResponse.json({ error: 'Conecte o Instagram em Configurações → Plugins para ver as publicações.' }, { status: 409 })
  }
  try {
    const after = new URL(request.url).searchParams.get('after') ?? undefined
    const token = decrypt(connection.access_token_enc)
    const [posts, picture] = await Promise.all([
      listInstagramPosts(connection.external_account_id, token, after),
      // Only decorates the preview, so its failure does not hide the posts.
      after ? null : instagramRequest<{ profile_picture_url?: string }>(
        encodeURIComponent(connection.external_account_id), token, { query: { fields: 'profile_picture_url' } },
      ).then((profile) => profile.profile_picture_url ?? null, () => null),
    ])
    return NextResponse.json(
      { ...posts, profile: { username: connection.username, picture } },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    if (error instanceof InstagramApiError && error.needsReconnect) await markReconnect(connection.id, error)
    return NextResponse.json({ error: explainInstagramError(error) }, { status: 502 })
  }
}
