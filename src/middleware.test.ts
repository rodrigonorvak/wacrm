import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// --- Scenario knobs the mock reads -----------------------------------------
// `mockUser`         — what getUser() resolves to (a refreshed session ⇒ user,
//                      or null for the logged-out path).
// `refreshedCookies` — cookies Supabase writes via setAll() during getUser(),
//                      i.e. the freshly *rotated* auth token. The whole point
//                      of the test is that these must survive onto whatever
//                      response the middleware returns — including redirects.
let mockUser: { id: string; app_metadata?: Record<string, unknown> } | null =
  null;
let mockProfile: Record<string, unknown> = {};
let refreshedCookies: Array<{
  name: string;
  value: string;
  options: Record<string, unknown>;
}> = [];

vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: {
      cookies: { setAll: (c: typeof refreshedCookies) => void };
    }
  ) => ({
    auth: {
      // Mirrors real auth-js: an expired access token is transparently
      // refreshed inside getUser(), which rotates the refresh token and
      // pushes the new cookies through setAll() before resolving.
      getUser: async () => {
        if (refreshedCookies.length) opts.cookies.setAll(refreshedCookies);
        return { data: { user: mockUser } };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: mockProfile,
          }),
        }),
      }),
    }),
  }),
}));

// Imported after the mock is registered.
const { middleware } = await import('./middleware');

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
  mockUser = null;
  mockProfile = { access_status: 'approved', account_id: 'account-1' };
  refreshedCookies = [];
});

afterEach(() => vi.clearAllMocks());

const ROTATED = {
  name: 'sb-test-auth-token',
  value: 'rotated-refresh-token',
  options: { path: '/', httpOnly: true },
};

describe('middleware — refreshed auth cookies survive redirects', () => {
  it('carries the rotated token when redirecting a signed-in user off /login', async () => {
    mockUser = { id: 'user-1' };
    refreshedCookies = [ROTATED];

    const res = await middleware(new NextRequest('https://app.test/login'));

    // Redirect to /dashboard…
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/dashboard');
    // …and the rotated cookie MUST ride along, otherwise the browser keeps
    // replaying the now-consumed refresh token and the session wedges until
    // the user manually clears cookies.
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it('carries the rotated token when redirecting an unauth user to /login', async () => {
    mockUser = null;
    // Even on the logged-out path getUser() may emit cookie writes (e.g.
    // clearing a dead session); those must not be dropped on the redirect.
    refreshedCookies = [{ ...ROTATED, value: 'cleared' }];

    const res = await middleware(new NextRequest('https://app.test/dashboard'));

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/login');
    expect(res.cookies.get(ROTATED.name)?.value).toBe('cleared');
  });

  it('asks for the login on every page of the CRM, but not on the link of a flow button', async () => {
    for (const page of ['/flows', '/flows/abc', '/agents', '/calendar', '/change-password']) {
      const res = await middleware(new NextRequest(`https://app.test${page}`));
      expect(res.headers.get('location'), page).toContain('/login');
    }
    const link = await middleware(new NextRequest('https://app.test/l/0a1b2c3d4e5f'));
    expect(link.headers.get('location')).toBeNull();
  });

  it('redirects a signed-in user with an invite token to /join/<token>', async () => {
    mockUser = { id: 'user-1' };
    refreshedCookies = [ROTATED];

    const res = await middleware(
      new NextRequest('https://app.test/login?invite=abc123')
    );

    expect(res.headers.get('location')).toContain('/join/abc123');
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it('passes through (no redirect) for a signed-in user on a protected page', async () => {
    mockUser = { id: 'user-1' };
    refreshedCookies = [ROTATED];

    const res = await middleware(new NextRequest('https://app.test/dashboard'));

    // No redirect — the normal NextResponse.next() already carries cookies.
    expect(res.headers.get('location')).toBeNull();
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it('does not force members to change their password', async () => {
    mockUser = { id: 'user-1', app_metadata: { must_change_password: true } };

    const res = await middleware(new NextRequest('https://app.test/dashboard'));

    expect(res.headers.get('location')).toBeNull();
  });

  it('does not block API requests for members with a legacy password flag', async () => {
    mockUser = { id: 'user-1', app_metadata: { must_change_password: true } };

    const res = await middleware(
      new NextRequest('https://app.test/api/account/members')
    );

    expect(res.status).not.toBe(403);
  });

  it('allows the password change page and endpoint for provisioned members', async () => {
    mockUser = { id: 'user-1', app_metadata: { must_change_password: true } };

    const page = await middleware(
      new NextRequest('https://app.test/change-password')
    );
    const endpoint = await middleware(
      new NextRequest('https://app.test/api/auth/change-password', {
        method: 'POST',
      })
    );

    expect(page.headers.get('location')).toBeNull();
    expect(endpoint.headers.get('location')).toBeNull();
  });

  it('allows unsubscribe links for users who must change their password', async () => {
    mockUser = { id: 'user-1', app_metadata: { must_change_password: true } };

    const page = await middleware(
      new NextRequest('https://app.test/email/unsubscribe?token=opaque')
    );
    const endpoint = await middleware(
      new NextRequest('https://app.test/api/email/unsubscribe', {
        method: 'POST',
      })
    );

    expect(page.headers.get('location')).toBeNull();
    expect(endpoint.status).toBe(200);
    expect(endpoint.headers.get('location')).toBeNull();
  });

  it('keeps the unsubscribe page public for signed-in users without approved profiles', async () => {
    mockUser = { id: 'user-1' };

    const response = await middleware(
      new NextRequest('https://app.test/email/unsubscribe?token=opaque')
    );

    expect(response.headers.get('location')).toBeNull();
  });
});

describe('middleware: login inside the Android app', () => {
  const open = (path: string, headers: Record<string, string> = {}) =>
    middleware(new NextRequest(`https://app.test${path}`, { headers }));
  const fromApp = { referer: 'android-app://br.com.malybo.crm/' };

  beforeEach(() => {
    mockUser = { id: 'user-1' };
  });

  it('asks for the login when only the browser is signed in', async () => {
    for (const response of [await open('/dashboard', fromApp), await open('/dashboard?app=1')]) {
      expect(response.headers.get('location')).toBe('https://app.test/login?app=1');
    }
    expect((await open('/login?app=1')).headers.get('location')).toBeNull();
  });

  it('opens straight after a login made in the app', async () => {
    const response = await open('/dashboard', { ...fromApp, cookie: 'crm_app_login=user-1' });
    expect(response.headers.get('location')).toBeNull();
  });

  it('changes nothing in the browser', async () => {
    expect((await open('/dashboard')).headers.get('location')).toBeNull();
    expect((await open('/login')).headers.get('location')).toBe('https://app.test/dashboard');
  });

  it('keeps the app mark when nobody is signed in', async () => {
    mockUser = null;
    const response = await open('/dashboard', fromApp);
    expect(response.headers.get('location')).toBe('https://app.test/login?app=1');
  });
});

describe('middleware — collaborator without a CRM', () => {
  it('goes from the CRM to the master panel, and is checked on every click', async () => {
    mockUser = { id: 'user-1' };
    mockProfile = { access_status: 'approved', account_id: null };

    const crm = await middleware(new NextRequest('https://app.test/dashboard'));
    expect(crm.headers.get('location')).toBe('https://app.test/central');

    const admin = await middleware(new NextRequest('https://app.test/central'));
    expect(admin.headers.get('location')).toBeNull();
    expect(admin.cookies.get('wacrm.access_ok')).toBeUndefined();
  });
});

describe('middleware — Malybo Gestão app', () => {
  it('asks for the Central login in the app, then lets it through', async () => {
    mockUser = { id: 'user-1' };
    mockProfile = { access_status: 'approved', account_id: 'acc-1' };
    const launch = () => new NextRequest('https://app.test/central?app=1');

    const first = await middleware(launch());
    expect(first.headers.get('location')).toBe('https://app.test/central/login?app=1');

    const signedIn = launch();
    signedIn.cookies.set('malybo_central_app', 'user-1');
    expect((await middleware(signedIn)).headers.get('location')).toBeNull();

    mockUser = null;
    expect((await middleware(launch())).headers.get('location')).toBe('https://app.test/central/login?app=1');
  });
});
