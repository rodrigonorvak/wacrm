import { NextResponse, type NextRequest } from 'next/server'
import { auditIntegrationChange, requireIntegrationAccess } from '@/lib/auth/integration-access'
import { explainInstagramError, InstagramApiError } from '@/lib/instagram/api'
import { callbackUrl } from '@/lib/instagram/callback-url'
import { ConnectionError, finishInstagramLogin } from '@/lib/instagram/connection'
import { isValidLoginState, LOGIN_COOKIE } from '@/lib/instagram/login-state'
import { getActivePlatformApp } from '@/lib/whatsapp/platform-app'

export const maxDuration = 60

/** Meta sends the person back here. Always ends on the plugin screen. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams
  const back = (result: string, message?: string) => {
    const url = new URL('/settings', request.nextUrl.origin)
    url.searchParams.set('tab', 'plugins')
    url.searchParams.set('plugin', 'instagram')
    url.searchParams.set('result', result)
    const response = NextResponse.redirect(url)
    response.cookies.set(LOGIN_COOKIE, '', { path: '/api/integrations/instagram', maxAge: 0 })
    // Read once by the screen. In the address anyone could write the text.
    if (message) {
      response.cookies.set('crm.instagram_error', message, { path: '/settings', maxAge: 60, sameSite: 'lax' })
    }
    return response
  }

  try {
    const access = await requireIntegrationAccess(request)
    if (!isValidLoginState(query.get('state'), request.cookies.get(LOGIN_COOKIE)?.value, access)) {
      return back('expired')
    }
    const code = query.get('code')
    if (!code) return back('cancelled')
    const app = await getActivePlatformApp()
    if (!app?.instagram_config_id) return back('failed')
    await auditIntegrationChange(access, 'instagram_connected', 'channel_connections')
    return back(await finishInstagramLogin({
      app,
      accountId: access.accountId,
      userId: access.userId,
      code,
      redirectUri: callbackUrl(app, request),
    }))
  } catch (error) {
    const known = error instanceof ConnectionError || error instanceof InstagramApiError
    console.error('[instagram] login failed:', error instanceof Error ? error.message : error)
    return back('failed', known ? explainInstagramError(error) : undefined)
  }
}
