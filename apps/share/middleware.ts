import { NextResponse, type NextRequest } from 'next/server';
import { securityHeaders } from '@hakemli/core';

/** A link's pages: the report and its neutral pages set a stricter content security policy of their own (lib/csp.ts). */
const LINK_PATH = /^\/r\/[^/]+(?:\/m\/.+)?$/;

/**
 * Puts the security headers on every answer of the share origin: nothing here is ever cached or indexed, and nothing
 * may frame it (docs/architecture/security.md). Under `/r/` the policy is left to the route, which knows the report's
 * scripts and buckets; every other header is the same.
 */
export function middleware(request: NextRequest) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const headers = securityHeaders({
    nonce,
    share: true,
    development: process.env.NODE_ENV === 'development',
    https: request.nextUrl.protocol === 'https:',
  });

  const forward = new Headers(request.headers);
  forward.set('x-nonce', nonce);
  // The framework reads the nonce for its own scripts from the policy on the request.
  forward.set('Content-Security-Policy', headers['Content-Security-Policy'] ?? '');

  const response = NextResponse.next({ request: { headers: forward } });
  const link = LINK_PATH.test(request.nextUrl.pathname);
  for (const [name, value] of Object.entries(headers)) {
    if (link && name === 'Content-Security-Policy') continue;
    response.headers.set(name, value);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon).*)'],
};
