import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { APP_LOGIN_COOKIE, isAppLaunch } from '@/lib/auth/app-login'
import { CENTRAL_APP_LOGIN_COOKIE, isCentralAppLaunch, isCentralPanelPath } from '@/lib/auth/central'
import { RESERVED_FORM_SLUGS } from '@/lib/forms/slug'

// Public form pages (crm.malybo.com.br/<form> and /f/<form>) need no
// session: skip the auth round-trip so they open fast for leads.
function isPublicFormPath(pathname: string): boolean {
  const match = pathname.match(/^\/(?:f\/)?([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/)
  return !!match && !RESERVED_FORM_SLUGS.has(match[1])
}

/** Pages that need a CRM account. */
const CRM_PAGES = [
  '/dashboard', '/inbox', '/contacts', '/pipelines', '/broadcasts', '/automations', '/settings', '/forms',
  '/more', '/agents', '/calendar', '/flows', '/monitor', '/notifications',
]

export async function middleware(request: NextRequest) {
  if (isPublicFormPath(request.nextUrl.pathname)) return NextResponse.next()
  // Buttons of the flows: whoever receives the message opens the site.
  if (request.nextUrl.pathname.startsWith('/l/')) return NextResponse.next()
  // Contract form, client password and team invite pages: public, token-protected.
  if (/^\/(?:convite|contrato(?:\/(?:acesso|assinar))?)\/[A-Za-z0-9_-]{20,64}\/?$/.test(request.nextUrl.pathname)) return NextResponse.next()

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // getUser() transparently refreshes an expired access token, which
  // ROTATES the refresh token and writes the new cookies onto
  // `supabaseResponse` via setAll() above. Any response we return in
  // place of `supabaseResponse` (every redirect / JSON branch below)
  // is a fresh object that does NOT carry those Set-Cookie headers, so
  // the rotated token never reaches the browser. The next request then
  // replays the old, now-consumed refresh token, the refresh fails, and
  // the session wedges — the user gets a broken reload after idling and
  // can only recover by manually clearing cookies (issue #288). Copy the
  // refreshed cookies onto whatever response we hand back to fix that.
  const withRefreshedCookies = <T extends NextResponse>(response: T): T => {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie)
    })
    return response
  }

  // Short-lived cache of the access_status check. Without this, every
  // sidebar click hits `profiles` (+ sometimes `account_creation_requests`)
  // on top of getUser(), which is what makes navigation feel sticky.
  // Cookie is httpOnly-ish via server-only write; max-age keeps it fresh
  // enough that a suspension still lands within ~5 minutes.
  const ACCESS_COOKIE = 'wacrm.access_ok'
  const accessCached =
    !!user && request.cookies.get(ACCESS_COOKIE)?.value === user.id
  const markAccessOk = (response: NextResponse) => {
    if (!user) return response
    response.cookies.set(ACCESS_COOKIE, user.id, {
      path: '/',
      maxAge: 60 * 5,
      sameSite: 'lax',
      httpOnly: true,
    })
    return response
  }
  const clearAccessOk = (response: NextResponse) => {
    response.cookies.set(ACCESS_COOKIE, '', {
      path: '/',
      maxAge: 0,
      sameSite: 'lax',
      httpOnly: true,
    })
    return response
  }

  // Members use the password set by the account owner; changing it is optional.
  const requiresPasswordChange = false
  const isPasswordChangePage = request.nextUrl.pathname === '/change-password'
  const isPasswordChangeApi = request.nextUrl.pathname === '/api/auth/change-password'
  const isPublicEmailUnsubscribeRoute =
    request.nextUrl.pathname === '/email/unsubscribe' ||
    request.nextUrl.pathname === '/api/email/unsubscribe'
  if (
    requiresPasswordChange &&
    !isPasswordChangePage &&
    !isPasswordChangeApi &&
    !isPublicEmailUnsubscribeRoute
  ) {
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return withRefreshedCookies(
        NextResponse.json(
          { error: 'Troque sua senha temporária antes de usar o CRM' },
          { status: 403 },
        ),
      )
    }
    const url = request.nextUrl.clone()
    url.pathname = '/change-password'
    url.search = ''
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  const isApprovalPage = [
    '/signup/complete',
    '/account-pending',
    '/account-denied',
    '/account-status',
    '/reset-password',
    '/api/account-creation-request',
  ].some(path => request.nextUrl.pathname.startsWith(path))
  if (
    user &&
    !accessCached &&
    !isApprovalPage &&
    !isPublicEmailUnsubscribeRoute &&
    !request.nextUrl.pathname.startsWith('/auth/')
  ) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('access_status, account_id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (profile?.access_status === 'pending') {
      const { data: creationRequest } = await supabase
        .from('account_creation_requests')
        .select('company, phone')
        .eq('user_id', user.id)
        .maybeSingle()
      const needsDetails = !creationRequest?.company || !creationRequest?.phone
      const url = request.nextUrl.clone()
      url.pathname = needsDetails ? '/signup/complete' : '/account-pending'
      url.search = ''
      return clearAccessOk(withRefreshedCookies(NextResponse.redirect(url)))
    }
    if (!profile || profile.access_status !== 'approved') {
      const url = request.nextUrl.clone()
      url.pathname = '/account-status'
      url.search = `?reason=${profile?.access_status === 'suspended'
        ? 'suspended'
        : profile?.access_status === 'deleted'
          ? 'deleted'
          : profile?.access_status === 'denied'
            ? 'denied'
            : 'unavailable'}`
      return clearAccessOk(withRefreshedCookies(NextResponse.redirect(url)))
    }
    if (profile.account_id === null) {
      // Master panel collaborator: there is no CRM to open. Not cached, so a
      // suspension takes effect on the next click.
      if (CRM_PAGES.some((path) => request.nextUrl.pathname.startsWith(path))) {
        const url = request.nextUrl.clone()
        url.pathname = '/central'
        url.search = ''
        return withRefreshedCookies(NextResponse.redirect(url))
      }
    } else {
      // Approved — stamp the short-lived cookie so the next few navigations
      // skip this round-trip.
      markAccessOk(supabaseResponse)
    }
  }

  if (user && request.nextUrl.pathname === '/account-pending') {
    const { data: profile } = await supabase
      .from('profiles')
      .select('access_status')
      .eq('user_id', user.id)
      .maybeSingle()
    if (profile?.access_status === 'pending') {
      const { data: creationRequest } = await supabase
        .from('account_creation_requests')
        .select('company, phone')
        .eq('user_id', user.id)
        .maybeSingle()
      if (!creationRequest?.company || !creationRequest?.phone) {
        const url = request.nextUrl.clone()
        url.pathname = '/signup/complete'
        url.search = ''
        return withRefreshedCookies(NextResponse.redirect(url))
      }
    }
  }

  // Opened from the Android app's icon: it shares Chrome's session, so ask
  // for the login once in the app itself.
  const isPage = !request.nextUrl.pathname.startsWith('/api/')
  const fromApp =
    isPage && isAppLaunch(request.headers.get('referer'), request.nextUrl.searchParams)
  const appNeedsLogin =
    !!user && fromApp && request.cookies.get(APP_LOGIN_COOKIE)?.value !== user.id
  if (appNeedsLogin) {
    if (request.nextUrl.pathname === '/login') return supabaseResponse
    if (request.nextUrl.pathname === '/dashboard' || request.nextUrl.pathname === '/pipelines') {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = '?app=1'
      return withRefreshedCookies(NextResponse.redirect(url))
    }
  }

  // Opened from the Malybo Gestão app: same idea, with the Central's own login.
  if (
    isPage &&
    isCentralPanelPath(request.nextUrl.pathname) &&
    isCentralAppLaunch(request.headers.get('referer'), request.nextUrl.searchParams) &&
    (!user || request.cookies.get(CENTRAL_APP_LOGIN_COOKIE)?.value !== user.id)
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/central/login'
    url.search = '?app=1'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Auth pages - redirect to dashboard if already logged in.
  // Exception: when an invite token is in the query string we
  // send the already-signed-in user to /join/<token> instead so
  // they can accept the invitation in one click. Without this,
  // a forwarded invite link to someone who's already signed in
  // would silently drop them on /dashboard.
  if (user && (
    request.nextUrl.pathname === '/login' ||
    (request.nextUrl.pathname === '/signup' && !request.nextUrl.pathname.startsWith('/signup/')) ||
    request.nextUrl.pathname === '/forgot-password'
  )) {
    const url = request.nextUrl.clone()
    const inviteToken = request.nextUrl.searchParams.get('invite')
    if (
      inviteToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/join/${encodeURIComponent(inviteToken)}`
      url.search = ''
    } else {
      url.pathname = '/dashboard'
      url.search = ''
    }
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Protected pages - redirect to login if not authenticated
  const protectedPaths = [...CRM_PAGES, '/change-password']
  if (!user && protectedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    if (fromApp) url.search = '?app=1'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // API routes that need auth (not webhooks)
  if (!user && request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
      !request.nextUrl.pathname.includes('/webhook')) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    )
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
