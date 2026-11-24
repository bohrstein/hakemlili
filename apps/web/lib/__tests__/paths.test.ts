import { describe, expect, it } from 'vitest';
import { REVIEWER_SIGN_IN, fromOurOwnPage, isPublicPath, orgPath, publicTestPath, reviewerPath, safeNext } from '../paths';

describe('isPublicPath', () => {
  it('opens the sign-in pages and the key API, and nothing else', () => {
    for (const path of ['/login', '/auth/complete', '/auth/signout', '/api/v1/whoami', '/api/v1/rpc/console_datasets', '/r/giris']) expect(isPublicPath(path)).toBe(true);
    for (const path of ['/', '/c/acme', '/c/acme/settings/members', '/no-access', '/api/media', '/api/v1x', '/api/v2/whoami', '/api/studies/x/snapshot', '/loginx', '/authx', '/dev/ui']) expect(isPublicPath(path)).toBe(false);
    // The reviewer app is closed but for its door (D-046).
    for (const path of ['/r', '/r/kazanc', '/r/profil', '/r/girisx', '/rx']) expect(isPublicPath(path)).toBe(false);
  });

  it('opens the building tools on a development server only', () => {
    expect(isPublicPath('/dev/ui', { development: true })).toBe(true);
    expect(isPublicPath('/dev/ui')).toBe(false);
    expect(isPublicPath('/c/acme', { development: true })).toBe(false);
  });
});

describe('safeNext', () => {
  it('keeps a path on this site, with its query', () => {
    expect(safeNext('/c/acme/settings/members')).toBe('/c/acme/settings/members');
    expect(safeNext('/c/acme/studies?tab=results')).toBe('/c/acme/studies?tab=results');
  });

  it('refuses anything that could leave the site', () => {
    for (const next of ['//evil.example', 'https://evil.example', 'http:evil', '/\\evil.example', '\\\\evil', 'javascript:alert(1)', 'c/acme', '', ' /c/acme', '/c/acme\n/x']) {
      expect(safeNext(next)).toBeNull();
    }
    expect(safeNext(null)).toBeNull();
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext(`/${'a'.repeat(600)}`)).toBeNull();
  });

  it('never sends someone back to the sign-in pages', () => {
    expect(safeNext('/login')).toBeNull();
    expect(safeNext('/login?next=/c/acme')).toBeNull();
    expect(safeNext('/auth/complete')).toBeNull();
  });
});

describe('orgPath', () => {
  it('builds console paths and escapes the slug', () => {
    expect(orgPath('acme')).toBe('/c/acme');
    expect(orgPath('acme', 'settings', 'members')).toBe('/c/acme/settings/members');
    expect(orgPath('a/b')).toBe('/c/a%2Fb');
  });
});

describe('fromOurOwnPage', () => {
  const OWN = 'https://app.example';
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

  it('believes the browser when it says the request is same-origin', () => {
    expect(fromOurOwnPage(headers({ 'sec-fetch-site': 'same-origin' }), OWN)).toBe(true);
  });

  it('accepts our own form even though the browser writes "Origin: null" under our referrer policy', () => {
    expect(fromOurOwnPage(headers({ 'sec-fetch-site': 'same-origin', origin: 'null' }), OWN)).toBe(true);
  });

  it('refuses a request from another site, a sibling subdomain, or the address bar', () => {
    for (const site of ['cross-site', 'same-site', 'none']) expect(fromOurOwnPage(headers({ 'sec-fetch-site': site, origin: OWN }), OWN)).toBe(false);
  });

  it('falls back to the origin for a browser that does not say: refused only when it names another origin', () => {
    expect(fromOurOwnPage(headers({}), OWN)).toBe(true);
    expect(fromOurOwnPage(headers({ origin: OWN }), OWN)).toBe(true);
    expect(fromOurOwnPage(headers({ origin: 'null' }), OWN)).toBe(true);
    expect(fromOurOwnPage(headers({ origin: 'https://evil.example' }), OWN)).toBe(false);
  });
});

describe('reviewerPath', () => {
  it('builds the reviewer app\'s addresses, its home being /r', () => {
    expect(reviewerPath()).toBe('/r');
    expect(reviewerPath('kazanc')).toBe('/r/kazanc');
    expect(reviewerPath('katil', 'a b/c')).toBe('/r/katil/a%20b%2Fc');
    expect(REVIEWER_SIGN_IN).toBe('/r/giris');
    // The door is no place to come back to after signing in.
    expect(safeNext(REVIEWER_SIGN_IN)).toBeNull();
    expect(safeNext(reviewerPath('kazanc'))).toBe('/r/kazanc');
  });
});

describe('a public link', () => {
  it('needs no session, and is a place to come back to after signing in (D-046)', () => {
    expect(publicTestPath('abc def')).toBe('/t/abc%20def');
    expect(isPublicPath('/t/abc')).toBe(true);
    expect(isPublicPath('/tx')).toBe(false);
    expect(safeNext('/t/abc')).toBe('/t/abc');
    for (const path of ['/login', '/auth/complete', '/r/giris', '/api/v1/whoami']) expect(safeNext(path)).toBeNull();
  });
});
