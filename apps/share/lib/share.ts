/**
 * The share routes as plain functions (docs/architecture/security.md, "Share links"), ported from eval-share's
 * `app/r/[token]/route.ts` and `app/r/[token]/m/[...key]/route.ts`. The route files give them the database, the
 * vault key and the connector; tests give them stand-ins.
 */
import { isValidStorageKey, parseSnapshot, sealBinding, type Locale, type RateLimiter } from '@hakemli/core';
import { isTokenShape, open } from '@hakemli/core/node';
import type { OpenedReport, SharedConnection } from '@hakemli/db';
import { PAGE_CSP, reportCsp } from './csp';
import { logEvent, type LogFields } from './log';
import { isPreviewAgent, page } from './pages';
import { snapshotHtml } from './snapshot';

/** How long a signed link lives, and how long the redirect to it may be reused (less, so it never points at a dead one). */
export const LINK_SECONDS = 900;
export const REDIRECT_CACHE_SECONDS = 300;

export type ShareDeps = {
  /** The report a live link opens, counting the opening; null for any other secret; throws when the database fails. */
  open(token: string): Promise<OpenedReport | null>;
  /** The connection to sign one object of a live link's report through, or null; throws when the database fails. */
  media(token: string, key: string): Promise<SharedConnection | null>;
  /** A signed link for one key, or a thrown error. Null when this server has no way to sign at all. */
  sign: ((connection: SharedConnection, key: string, expiresIn: number) => Promise<string>) | null;
  /** The vault key (base64). Empty when it is not set. */
  vaultKey: string;
  /** This origin, as visitors reach it. */
  self: string;
  locale: Locale;
  /** Media signatures per link. */
  limiter: RateLimiter;
  /** Requests per visitor (their address, as the platform reports it), across links: guessing secrets costs a budget. */
  visitors: RateLimiter;
  visitor: string | null;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

/**
 * The report a private link opens, locked down; otherwise one of the neutral pages. An uploaded report is its own HTML
 * under the report policy; a frozen snapshot is drawn here from its counts and runs no script at all.
 */
export async function reportResponse(token: string, userAgent: string | null, deps: ShareDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  if (isPreviewAgent(userAgent)) return page('preview', deps.locale);
  if (!isTokenShape(token)) return page('gone', deps.locale);
  if (tooMany(deps)) return page('unavailable', deps.locale, { 'Retry-After': '60' });
  let found: OpenedReport | null;
  try {
    found = await deps.open(token);
  } catch (error) {
    log('share.open_failed', { code: (error as { code?: string })?.code ?? 'unknown' });
    return page('unavailable', deps.locale);
  }
  if (!found) return page('gone', deps.locale);
  let html: string;
  try {
    html = open(found.sealed, sealBinding(found.orgId, found.slug), deps.vaultKey);
  } catch {
    // A wrong or missing vault key: the operator has to fix it, the visitor can only wait.
    log('share.unseal_failed', { org: found.orgId, slug: found.slug });
    return page('unavailable', deps.locale);
  }
  if (found.kind === 'snapshot') {
    let snapshot: ReturnType<typeof parseSnapshot>;
    try {
      snapshot = parseSnapshot(JSON.parse(html));
    } catch {
      snapshot = null;
    }
    if (!snapshot) {
      log('share.snapshot_unreadable', { org: found.orgId, slug: found.slug });
      return page('unavailable', deps.locale);
    }
    return new Response(snapshotHtml(snapshot, deps.locale), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': PAGE_CSP },
    });
  }
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': reportCsp({ scriptHashes: found.scriptHashes, self: deps.self, buckets: found.buckets }),
    },
  });
}

/** Whether this visitor has used their budget. A visitor the platform does not name is not counted. */
const tooMany = (deps: ShareDeps) => deps.visitor !== null && !deps.visitors.take(deps.visitor, deps.now());

const json = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** A short-lived link to one object of the report a live link opens, and to nothing else in the bucket. */
export async function mediaResponse(token: string, parts: readonly string[], deps: ShareDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const key = parts.join('/');
  if (!isValidStorageKey(key)) return json(400, { error: 'not a media key' });
  if (!isTokenShape(token)) return json(404, { error: 'not found' });
  if (tooMany(deps)) return json(429, { error: 'too many requests' }, { 'Retry-After': '60' });
  // Per link: one recipient playing a report asks for its clips one by one, never hundreds a minute.
  if (!deps.limiter.take(token, deps.now())) return json(429, { error: 'too many requests' }, { 'Retry-After': '60' });
  let connection: SharedConnection | null;
  try {
    connection = await deps.media(token, key);
  } catch (error) {
    log('share.media_check_failed', { code: (error as { code?: string })?.code ?? 'unknown' });
    return json(503, { error: 'try again' });
  }
  if (!connection) return json(404, { error: 'not found' });
  if (!deps.sign) {
    log('share.not_configured', { connection: connection.id });
    return json(503, { error: 'try again' });
  }
  let url: string;
  try {
    url = await deps.sign(connection, key, LINK_SECONDS);
  } catch (error) {
    // The connector's errors carry a code and a closed detail, never a link or a key.
    const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'unknown';
    log('share.sign_failed', { connection: connection.id, code });
    return json(503, { error: 'try again' });
  }
  return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': `private, max-age=${REDIRECT_CACHE_SECONDS}` } });
}
