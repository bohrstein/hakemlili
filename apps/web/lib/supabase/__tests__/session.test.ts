import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

const request = (path: string, cookie?: string) =>
  cookie ? new NextRequest(`https://app.example${path}`, { headers: { cookie } }) : new NextRequest(`https://app.example${path}`);

const b64url = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
/** A session the auth client believes in but must refresh (its access token expired long ago): the refresh needs the auth server. */
const EXPIRED_SESSION_COOKIE = `sb-127-auth-token=base64-${b64url({
  access_token: `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: 'u', exp: 1, aud: 'authenticated' })}.sig`,
  refresh_token: 'refresh',
  expires_at: 1,
  expires_in: 3600,
  token_type: 'bearer',
  user: { id: 'u', aud: 'authenticated' },
})}`;

async function load({ configured = true }: { configured?: boolean } = {}) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', configured ? 'http://127.0.0.1:9' : ''); // nothing listens here: the auth server is "down"
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', configured ? 'anon' : '');
  return (await import('@/lib/supabase/session')).updateSession;
}

const location = (response: Response) => new URL(response.headers.get('location') ?? 'https://none.example/none');

describe('updateSession', () => {
  let fetchSpy: MockInstance<typeof fetch>;
  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('parity: review desk', () => {
    it('sends a visitor without a session to /login without asking the auth server', async () => {
      const updateSession = await load();
      const res = await updateSession(request('/c/acme/studies?tab=results'));
      expect(res.status).toBe(307);
      expect(location(res).pathname).toBe('/login');
      expect(location(res).searchParams.get('next')).toBe('/c/acme/studies?tab=results');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('answers a media request without a session with 401', async () => {
      const updateSession = await load();
      expect((await updateSession(request('/api/media?key=exports/a.mp4'))).status).toBe(401);
    });

    it('lets the login page and the auth routes through without a session', async () => {
      const updateSession = await load();
      expect((await updateSession(request('/login'))).headers.get('location')).toBeNull();
      expect((await updateSession(request('/auth/complete?next=/c/acme'))).headers.get('location')).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('says the sign-in service is unavailable, quickly, when the auth server cannot be reached', async () => {
      const updateSession = await load();
      const started = Date.now();
      const res = await updateSession(request('/c/acme', EXPIRED_SESSION_COOKIE));
      expect(res.status).toBe(307);
      expect(location(res).searchParams.get('error')).toBe('unavailable');
      expect(Date.now() - started).toBeLessThan(8000);
    }, 12000);

    it('answers a media request with 503, not a redirect, when the auth server cannot be reached', async () => {
      const updateSession = await load();
      expect((await updateSession(request('/api/media?key=exports/a.mp4', EXPIRED_SESSION_COOKIE))).status).toBe(503);
    }, 12000);
  });

  it('closes everything that is not listed as public: the console, the home page, an unknown path', async () => {
    const updateSession = await load();
    for (const path of ['/', '/c/acme/settings/members', '/no-access', '/anything/else']) {
      const res = await updateSession(request(path));
      expect(res.status).toBe(307);
      expect(location(res).pathname).toBe('/login');
    }
  });

  it('sends a visitor of the reviewer app to its own door, and lets the door through (D-046)', async () => {
    const updateSession = await load();
    for (const path of ['/r', '/r/kazanc']) {
      const res = await updateSession(request(path));
      expect(res.status).toBe(307);
      expect(location(res).pathname).toBe('/r/giris');
      expect(location(res).searchParams.get('next')).toBe(path);
    }
    // A path that only begins with the same letter is the console's.
    expect(location(await updateSession(request('/rx'))).pathname).toBe('/login');
    expect((await updateSession(request('/r/giris'))).headers.get('location')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('adds no `next` when the visitor asked for the home page', async () => {
    const updateSession = await load();
    expect(location(await updateSession(request('/'))).search).toBe('');
  });

  it('keeps the building tools closed outside a development server', async () => {
    const updateSession = await load();
    expect((await updateSession(request('/dev/ui'))).status).toBe(307);
  });

  it('stays closed, and asks no one, when the project is not configured', async () => {
    const updateSession = await load({ configured: false });
    expect((await updateSession(request('/c/acme', EXPIRED_SESSION_COOKIE))).status).toBe(307);
    expect((await updateSession(request('/login'))).headers.get('location')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('hands the page the request headers it was given, such as the nonce', async () => {
    const updateSession = await load();
    const forward = new Headers({ 'x-nonce': 'abc' });
    const res = await updateSession(request('/login'), forward);
    // Next marks forwarded request headers on the response it builds.
    expect(res.headers.get('x-middleware-request-x-nonce')).toBe('abc');
  });
});
