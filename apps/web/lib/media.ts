/**
 * The media routes as plain functions (docs/architecture/bucket-access.md, "Media route"). The route files give them a
 * session, the database and the connector; tests give them stand-ins. Bytes never pass through here: a permitted key
 * becomes a short-lived link and the browser fetches it from the customer's bucket.
 */
import { isValidStorageKey, parseMediaContext, parseMediaSource, type MediaContext, type RateLimiter } from '@hakemli/core';
import { DbError, type MediaGrant } from '@hakemli/db';
import { z } from 'zod';
import { logEvent, type LogFields } from './log';

/** How long a signed link lives. The redirect to it is cached for less, so a cached redirect never points at a dead link. */
export const LINK_SECONDS = 900;
export const REDIRECT_CACHE_SECONDS = 300;
export const MAX_KEYS_PER_SIGN = 100;

export type MediaDeps = {
  /** Who is asking, from the session; null without one. */
  userId(): Promise<string | null>;
  /** The keys among these the caller may read; on the desk, of the parts in the connection `source` when given. */
  grant(context: MediaContext, keys: readonly string[], source: string | null): Promise<MediaGrant | null>;
  /** A signed link for one key, or a thrown error. Null when this server has no way to sign at all. */
  sign: ((connection: MediaGrant['connection'], key: string, expiresIn: number) => Promise<string>) | null;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

const json = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

const refused = {
  signin: () => json(401, { error: 'not signed in' }),
  input: () => json(400, { error: 'not a media request' }),
  missing: () => json(404, { error: 'not found' }),
  often: () => json(429, { error: 'too many requests' }, { 'Retry-After': '60' }),
  unavailable: () => json(503, { error: 'media unavailable' }),
};

/** The answer for a database failure: a session the database does not accept is no session. */
function dbFailure(error: unknown): Response {
  if (error instanceof DbError && (error.code === 'signed_out' || error.code === 'forbidden')) return refused.signin();
  if (error instanceof DbError && error.code === 'invalid') return refused.input();
  return refused.unavailable();
}

async function signed(deps: MediaDeps, grant: MediaGrant, keys: readonly string[]): Promise<Response | Map<string, string>> {
  const log = deps.log ?? logEvent;
  if (!deps.sign) {
    log('media.not_configured', { connection: grant.connection.id });
    return refused.unavailable();
  }
  const links = new Map<string, string>();
  try {
    for (const key of keys) links.set(key, await deps.sign(grant.connection, key, LINK_SECONDS));
  } catch (error) {
    // The connector's errors carry a code and a closed detail, never a link or a key.
    const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'unknown';
    const detail = typeof (error as { detail?: unknown })?.detail === 'string' ? (error as { detail: string }).detail : null;
    log('media.sign_failed', { connection: grant.connection.id, code, detail });
    return refused.unavailable();
  }
  return links;
}

/** A `source` that is there must be a connection id; one that is not there is null. */
function sourceOf(value: string | null | undefined): string | null | undefined {
  return value === null || value === undefined ? null : (parseMediaSource(value) ?? undefined);
}

/** GET /api/media?ctx=connection:<id>&key=<key>[&source=<connection id>]: a redirect to one file. */
export async function getMedia(url: URL, deps: MediaDeps): Promise<Response> {
  const user = await deps.userId();
  if (!user) return refused.signin();
  const context = parseMediaContext(url.searchParams.get('ctx'));
  const key = url.searchParams.get('key');
  const source = sourceOf(url.searchParams.get('source'));
  if (!context || !isValidStorageKey(key) || source === undefined) return refused.input();
  if (!deps.limiter.take(user, deps.now())) return refused.often();

  let grant: MediaGrant | null;
  try {
    grant = await deps.grant(context, [key], source);
  } catch (error) {
    return dbFailure(error);
  }
  // Not a member, no such connection, or a key outside its folder: one answer for all three.
  if (!grant || !grant.keys.includes(key)) return refused.missing();

  const links = await signed(deps, grant, [key]);
  if (links instanceof Response) return links;
  return new Response(null, {
    status: 302,
    headers: {
      Location: links.get(key) ?? '',
      // Going back to a file reuses what the browser has; kept short, so a link signed with bad credentials does not stick.
      'Cache-Control': `private, max-age=${REDIRECT_CACHE_SECONDS}`,
      'Referrer-Policy': 'no-referrer',
    },
  });
}

const signBody = z.object({
  ctx: z.string(),
  keys: z.array(z.string()).min(1).max(MAX_KEYS_PER_SIGN),
  source: z.string().optional(),
});

/**
 * POST /api/media/sign {ctx, keys, source?}: links for many files of one context (and on the desk, one connection) at
 * once, so a page can load the next ones ahead. Keys the caller may not read are left out of the answer.
 */
export async function signMedia(body: unknown, deps: MediaDeps): Promise<Response> {
  const user = await deps.userId();
  if (!user) return refused.signin();
  const parsed = signBody.safeParse(body);
  const context = parsed.success ? parseMediaContext(parsed.data.ctx) : null;
  const source = parsed.success ? sourceOf(parsed.data.source) : undefined;
  if (!parsed.success || !context || source === undefined || !parsed.data.keys.every((key) => isValidStorageKey(key))) return refused.input();
  if (!deps.limiter.take(user, deps.now())) return refused.often();

  let grant: MediaGrant | null;
  try {
    grant = await deps.grant(context, [...new Set(parsed.data.keys)], source);
  } catch (error) {
    return dbFailure(error);
  }
  if (!grant) return refused.missing();

  const links = await signed(deps, grant, grant.keys);
  if (links instanceof Response) return links;
  return json(200, { expiresIn: LINK_SECONDS, links: Object.fromEntries(links) });
}
