import type { NextRequest } from 'next/server';
import { GCS_HOST, securityHeaders } from '@hakemli/core';
import { TURNSTILE_ORIGIN, supabaseOrigin } from '@/lib/env';
import { updateSession } from '@/lib/supabase/session';

/**
 * Runs before every page and route: checks the session (everything is closed unless listed as public) and puts the
 * security headers on the answer, whatever it is. A fresh nonce goes to the page through the request headers, so the
 * framework's own scripts carry it and no other inline script runs (docs/architecture/security.md).
 */
export async function middleware(request: NextRequest) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const supabase = supabaseOrigin();
  const headers = securityHeaders({
    nonce,
    // Text parts and waveforms read a file's bytes from the bucket, so the bucket host is also a place to fetch from.
    connect: [...(supabase ? [supabase] : []), 'https://*.amazonaws.com', `https://${GCS_HOST}`],
    scripts: [TURNSTILE_ORIGIN],
    frames: [TURNSTILE_ORIGIN],
    // A file of a customer's bucket arrives after our redirect from https://<bucket>.s3.<region>.amazonaws.com, or from
    // Google Cloud Storage's one host (D-041).
    media: ['https://*.amazonaws.com', `https://${GCS_HOST}`],
    development: process.env.NODE_ENV === 'development',
    https: request.nextUrl.protocol === 'https:',
  });

  const forward = new Headers(request.headers);
  forward.set('x-nonce', nonce);
  // The framework reads the nonce for its own scripts from the policy on the request.
  forward.set('Content-Security-Policy', headers['Content-Security-Policy'] ?? '');

  const response = await updateSession(request, forward);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

export const config = {
  // Static files are not pages: they need no session and carry no script of ours to guard.
  // The customer template under /connect is public on purpose: a customer's developer downloads it without an account.
  // Our own static files: the brand photograph, the customer setup template, and the development gallery's samples.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon|brand/|connect/|dev-media/).*)'],
};
