/**
 * Paths of the web app and the two questions asked about them: may a visitor without a session see this, and is this
 * a safe place to send someone after sign-in. Routes: docs/product/surfaces.md.
 */
/**
 * The key API carries its own credential, a key in the authorization header, and is never asked for a session (D-044).
 * `/r/giris` is the reviewer door: anyone may open an account there; `/t/<token>` is a study's public link, opened with
 * or without an account (D-046).
 */
const PUBLIC = ['/login', '/auth/', '/api/v1/', '/r/giris', '/t/'];
/** Where signing in happens: never a place to come back to after it. */
const SIGN_IN = ['/login', '/auth/', '/api/v1/', '/r/giris'];
/** Tools for building the interface. They hold no data, and a production build answers 404 for them. */
const DEVELOPMENT_ONLY = ['/dev/'];

/** Everything needs a session unless it is listed here: the default is closed. */
export function isPublicPath(path: string, { development = false }: { development?: boolean } = {}): boolean {
  const open = development ? [...PUBLIC, ...DEVELOPMENT_ONLY] : PUBLIC;
  return open.some((prefix) => path === prefix || path === prefix.replace(/\/$/, '') || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`));
}

const MAX_NEXT_LENGTH = 512;

/**
 * Where to go after sign-in, taken from a `next` parameter. Only a path on this site is accepted: `//host`, a scheme,
 * a backslash or a control character would send the person somewhere else with our name on the link.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (typeof next !== 'string' || next.length === 0 || next.length > MAX_NEXT_LENGTH) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return null;
  // Never back to the sign-in pages themselves: that is a loop. A public link is a fine place to come back to.
  const path = next.split(/[?#]/)[0] ?? '';
  if (SIGN_IN.some((prefix) => path === prefix || path === prefix.replace(/\/$/, '') || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))) return null;
  return next;
}

export const orgPath = (slug: string, ...rest: string[]): string => ['/c', encodeURIComponent(slug), ...rest].join('/');

/** The reviewer app (D-046): its home is the list of tasks; `giris` is its door. */
export const reviewerPath = (...rest: string[]): string => ['/r', ...rest.map(encodeURIComponent)].join('/');
export const REVIEWER_SIGN_IN = '/r/giris';

/** A page of our own staff's screens (P1B-04): the quality queue and panel requests. Not public; staff only. */
export const opsPath = (...rest: string[]): string => ['/ops', ...rest.map(encodeURIComponent)].join('/');

/** A study's public link (D-046). */
export const publicTestPath = (token: string): string => `/t/${encodeURIComponent(token)}`;

/** A study's desk: its board, a group run (`g/<n>`), or the queue of a study without groups (`q`). */
export const deskPath = (study: string, ...rest: string[]): string => ['/d', encodeURIComponent(study), ...rest].join('/');

/** The cookie that remembers which organization a person last worked in. */
export const ORG_COOKIE = 'hakemli_org';

/**
 * Did this request come from one of our own pages? For a form that changes something (sign-out). The browser says
 * so itself in `Sec-Fetch-Site`. The `Origin` header cannot be relied on here: our pages send
 * `Referrer-Policy: no-referrer`, and under it a browser writes `Origin: null` even on a same-origin form post.
 * An old browser without `Sec-Fetch-Site` is refused only when it names another origin outright; the session cookie is
 * not sent on a cross-site post in any case.
 */
export function fromOurOwnPage(headers: { get(name: string): string | null }, ownOrigin: string): boolean {
  const site = headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin';
  const origin = headers.get('origin');
  return origin === null || origin === 'null' || origin === ownOrigin;
}
