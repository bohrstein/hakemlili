import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_CONFIGURED, SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/env';
import { REVIEWER_SIGN_IN, isPublicPath, reviewerPath } from '@/lib/paths';

/** How long a sign-in check may take. The client retries a failing auth server for much longer than the platform allows a middleware to run. */
const AUTH_BUDGET_MS = 6000;

const hasSessionCookie = (request: NextRequest) => request.cookies.getAll().some((c) => c.name.startsWith('sb-') && c.name.includes('auth-token'));

function deny(request: NextRequest, reason: 'signin' | 'unavailable'): NextResponse {
  const path = request.nextUrl.pathname;
  if (path.startsWith('/api/')) {
    return NextResponse.json({ error: reason === 'signin' ? 'not signed in' : 'sign-in service unavailable' }, { status: reason === 'signin' ? 401 : 503 });
  }
  const url = request.nextUrl.clone();
  // The reviewer app has its own door (D-046); everything else signs in at the console's.
  url.pathname = path === reviewerPath() || path.startsWith(`${reviewerPath()}/`) ? REVIEWER_SIGN_IN : '/login';
  const next = path === '/' ? '' : `next=${encodeURIComponent(path + request.nextUrl.search)}`;
  url.search = [next, reason === 'unavailable' ? 'error=unavailable' : ''].filter(Boolean).join('&').replace(/^/, '?').replace(/^\?$/, '');
  return NextResponse.redirect(url);
}

/**
 * Refreshes the session cookie and sends anyone without a session to /login. Everything is closed unless
 * `isPublicPath` opens it. No session cookie means no one to refresh: the auth server is not asked at all. With one,
 * it is asked within a time budget; if it does not answer, the visitor gets a clear "try again" instead of a platform
 * timeout. `forward` are the request headers the page will see (the middleware adds the nonce there).
 *
 * Ported from Review Desk with its tests (docs/engineering/porting.md).
 */
export async function updateSession(request: NextRequest, forward: Headers = request.headers): Promise<NextResponse> {
  const path = request.nextUrl.pathname;
  const open = isPublicPath(path, { development: process.env.NODE_ENV === 'development' });
  const pass = () => NextResponse.next({ request: { headers: forward } });

  if (!AUTH_CONFIGURED || !hasSessionCookie(request)) {
    return open ? pass() : deny(request, 'signin');
  }
  let response = pass();
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        // The page must see the refreshed session too: rebuild the forwarded cookie header from the request's jar.
        forward.set('cookie', request.cookies.toString());
        response = pass();
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
    global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal: AbortSignal.timeout(AUTH_BUDGET_MS) }) },
  });
  let user: unknown = null;
  let answered = true;
  try {
    const result = await Promise.race([
      supabase.auth.getUser(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('auth budget exceeded')), AUTH_BUDGET_MS)),
    ]);
    user = result.data.user;
    // The auth server answered with a server error: same as no answer.
    if (!user && result.error && /fetch|50\d|52\d/i.test(`${result.error.name} ${result.error.status ?? ''}`)) answered = false;
  } catch {
    answered = false;
  }
  if (!user) return open ? response : deny(request, answered ? 'signin' : 'unavailable');
  return response;
}
