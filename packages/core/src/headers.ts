/**
 * The security headers of every response, as a pure function (docs/architecture/security.md, "Origins, headers,
 * uploaded HTML"). Both apps build theirs here, in their middleware, so the rules are written and tested once.
 *
 * The policy starts from nothing ('self') and each allowance has a reason:
 *   - scripts run only with this response's nonce (and what such a script loads), so an injected tag does not run;
 *   - styles may be inline, because the framework and `style=""` attributes need it;
 *   - the page may talk to the origins named in `connect` (the database's API) and frame those in `frames` (the
 *     captcha), and nothing may frame the page.
 */
export type SecurityHeaderOptions = {
  /** A fresh random value per response. Without it no inline script runs. */
  nonce?: string;
  /** Origins the page may call: the Supabase project. */
  connect?: readonly string[];
  /** Origins the page may load scripts from besides its own nonce. */
  scripts?: readonly string[];
  /** Origins the page may show in a frame: the captcha. */
  frames?: readonly string[];
  /** Origins images and media may come from besides the app itself: a customer's bucket. */
  media?: readonly string[];
  /** The development server needs `eval` and a websocket for hot reload. Never set in production. */
  development?: boolean;
  /** Served over https: adds Strict-Transport-Security. */
  https?: boolean;
  /** A share page: never stored, never indexed. */
  share?: boolean;
};

// A scheme and a host, maybe a port. The host may start with one `*.` label, which matches any subdomain: the media
// of a customer's bucket comes from `https://<bucket>.s3.<region>.amazonaws.com`, a host we learn per organization.
const ORIGIN = /^(https?|wss?):\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?$/i;
const NONCE = /^[A-Za-z0-9+/_=-]{16,}$/;

/** An origin is a scheme, a host and maybe a port: anything else could smuggle a directive into the header. */
function origins(list: readonly string[] | undefined): string[] {
  return (list ?? []).map((value) => {
    if (!ORIGIN.test(value)) throw new RangeError('A content security policy source must be a bare origin.');
    return value.toLowerCase();
  });
}

export function contentSecurityPolicy(options: SecurityHeaderOptions = {}): string {
  if (options.nonce !== undefined && !NONCE.test(options.nonce)) throw new RangeError('The nonce is not a base64 value.');
  const dev = options.development === true;
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...(options.nonce ? [`'nonce-${options.nonce}'`, "'strict-dynamic'"] : []), ...origins(options.scripts), ...(dev ? ["'unsafe-eval'"] : [])]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', ...origins(options.media)]],
    ['media-src', ["'self'", 'blob:', ...origins(options.media)]],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...origins(options.connect), ...(dev ? ['ws:'] : [])]],
    ['frame-src', origins(options.frames).length > 0 ? origins(options.frames) : ["'none'"]],
    ['frame-ancestors', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['object-src', ["'none'"]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ');
}

export function securityHeaders(options: SecurityHeaderOptions = {}): Record<string, string> {
  return {
    'Content-Security-Policy': contentSecurityPolicy(options),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
    ...(options.https ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
    ...(options.share ? { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } : {}),
  };
}
