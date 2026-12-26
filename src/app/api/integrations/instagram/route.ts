import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { auditIntegrationChange, requireIntegrationAccess } from '@/lib/auth/integration-access'
import { explainInstagramError, InstagramApiError, listInstagramAccounts, loginUrl } from '@/lib/instagram/api'
import {
  chooseInstagramAccount, ConnectionError, disconnectInstagram, loadInstagramConnection, markReconnect,
  toPublicConnection,
} from '@/lib/instagram/connection'
import { createLoginState, LOGIN_COOKIE, LOGIN_MINUTES } from '@/lib/instagram/login-state'
import { callbackUrl } from '@/lib/instagram/callback-url'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getActivePlatformApp } from '@/lib/whatsapp/platform-app'

const TABLE = 'channel_connections'

function connectionFailure(error: unknown) {
  if (error instanceof ConnectionError || error instanceof InstagramApiError) {
    return NextResponse.json({ error: explainInstagramError(error) }, { status: 400 })
  }
  return toErrorResponse(error)
}

/** How the connection stands. `?accounts=1` also lists the accounts to choose from. */
export async function GET(request: Request) {
  try {
    const { accountId } = await requireIntegrationAccess(request)
    const [app, connection] = await Promise.all([getActivePlatformApp(), loadInstagramConnection(accountId)])
    let accounts
    if (connection && new URL(request.url).searchParams.get('accounts')) {
      try {
        accounts = await listInstagramAccounts(decrypt(connection.access_token_enc))
      } catch (error) {
        if (error instanceof InstagramApiError && error.needsReconnect) await markReconnect(connection.id, error)
        return connectionFailure(error)
      }
    }
    return NextResponse.json({
      available: !!app?.instagram_config_id && !!app.app_secret_encrypted,
      connection: connection ? toPublicConnection(connection) : null,
      ...(accounts ? { accounts } : {}),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** Starts the login: gives the address of Meta's window. */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireIntegrationAccess(request)
    const app = await getActivePlatformApp()
    if (!app?.instagram_config_id || !app.app_secret_encrypted) {
      return NextResponse.json({ error: 'A conexão com o Instagram ainda não foi liberada na plataforma.' }, { status: 400 })
    }
    const { state, nonce } = createLoginState(accountId, userId)
    const response = NextResponse.json({ url: loginUrl(app, callbackUrl(app, request), state) })
    response.cookies.set(LOGIN_COOKIE, nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/integrations/instagram',
      maxAge: LOGIN_MINUTES * 60,
    })
    return response
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** Picks the account, or tries to turn the notices on again. */
export async function PATCH(request: Request) {
  try {
    const access = await requireIntegrationAccess(request)
    const body = (await request.json().catch(() => ({}))) as { external_account_id?: unknown }
    if (typeof body.external_account_id !== 'string') {
      return NextResponse.json({ error: 'Escolha uma conta do Instagram.' }, { status: 400 })
    }
    await auditIntegrationChange(access, 'instagram_account_chosen', TABLE)
    return NextResponse.json({ status: await chooseInstagramAccount(access.accountId, body.external_account_id) })
  } catch (error) {
    return connectionFailure(error)
  }
}

export async function DELETE(request: Request) {
  try {
    const access = await requireIntegrationAccess(request)
    await auditIntegrationChange(access, 'instagram_disconnected', TABLE)
    return NextResponse.json(await disconnectInstagram(access.accountId))
  } catch (error) {
    return toErrorResponse(error)
  }
}
