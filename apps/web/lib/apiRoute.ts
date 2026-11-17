/**
 * The organization key API (D-044, docs/architecture/security.md, "Organization keys"): what the command line and coding
 * agents call. `POST /api/v1/rpc/:fn` runs one console function of the key's list through the key (`api_call`);
 * `GET /api/v1/whoami` says what the key is, its budget and what it may call. The key arrives as
 * `Authorization: Bearer hk_…`. The database checks it, counts the day's budget and acts as the key; this server holds
 * no session and no secret of its own for it, only the database's public key. A log line carries the key's prefix, the
 * function and the outcome, never the key or an argument.
 */
import type { RateLimiter } from '@hakemli/core';
import { DbError, KNOWN_STATES, call, openKey, refusalOf, type DbErrorCode, type RpcClient } from '@hakemli/db';
import { z } from 'zod';
import { logEvent, type LogFields } from './log';

export type ApiDeps = {
  /** The database as nobody: its public key and no session. The key in the call is the only credential. */
  client: RpcClient;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

/** What the route reads from a request: the authorization header and who is calling (the first forwarded address). */
export type ApiRequest = { authorization: string | null; caller: string | null };

const BEARER = /^Bearer (hk_[0-9a-f]{64})$/;
const FUNCTION = /^[a-z][a-z0-9_]{0,62}$/;
/** The largest body read. An import sends its items in batches well under this. */
export const MAX_BODY_BYTES = 1_000_000;

const STATUS: Record<DbErrorCode, number> = {
  signed_out: 401,
  forbidden: 403,
  invalid: 400,
  not_found: 404,
  conflict: 409,
  in_use: 409,
  last_owner: 409,
  over_budget: 429,
  unexpected: 502,
  unavailable: 503,
};

const json = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** A refusal: its word, and the database's state when a wrapper reads it, so the command line maps it back exactly. */
function fail(code: DbErrorCode | 'too_often' | 'too_large', state?: string): Response {
  const status = code === 'too_often' ? 429 : code === 'too_large' ? 413 : STATUS[code];
  // A missing or dead key: say how to authenticate, as HTTP asks of a 401.
  const headers: Record<string, string> = status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {};
  return json(status, { error: code, ...(state !== undefined ? { state } : {}) }, headers);
}

const prefixOf = (key: string) => key.slice(0, 11);

/** The key from the header, or null. Anything but `Bearer hk_` and 64 lowercase hex characters is not a key. */
export function keyOf(authorization: string | null): string | null {
  return authorization?.match(BEARER)?.[1] ?? null;
}

/** Spends the caller's budget for this instance. A caller with no address shares one budget with every other. */
function admitted(request: ApiRequest, deps: ApiDeps): boolean {
  return deps.limiter.take(request.caller ?? 'unknown', deps.now());
}

/**
 * Runs `fn` with `body` as its named arguments (`{"p_org": "…"}`), through the key. The answer is `{ data }`: the
 * function's own result, rows as an array.
 */
export async function apiCall(fn: string, body: unknown, request: ApiRequest, deps: ApiDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  if (!admitted(request, deps)) return fail('too_often');
  const key = keyOf(request.authorization);
  if (!key) return fail('signed_out');
  const args = body ?? {};
  if (!FUNCTION.test(fn) || typeof args !== 'object' || Array.isArray(args)) return fail('invalid');

  let answer: Awaited<ReturnType<RpcClient['rpc']>>;
  try {
    answer = await deps.client.rpc('api_call', { p_key: key, p_function: fn, p_args: args });
  } catch {
    log('api.call', { key: prefixOf(key), fn, outcome: 'unavailable' });
    return fail('unavailable');
  }
  if (answer.error) {
    const state = answer.error.code ?? '';
    const code = refusalOf(state);
    log('api.call', { key: prefixOf(key), fn, outcome: code, state: KNOWN_STATES.has(state) ? state : 'other' });
    return fail(code, KNOWN_STATES.has(state) ? state : undefined);
  }
  log('api.call', { key: prefixOf(key), fn, outcome: 'ok' });
  return json(200, { data: answer.data ?? null });
}

const functionList = z.array(z.string());

/** The key's organization, role, name and budget, and the functions it may call. Counts as one call. */
export async function apiWhoami(request: ApiRequest, deps: ApiDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  if (!admitted(request, deps)) return fail('too_often');
  const key = keyOf(request.authorization);
  if (!key) return fail('signed_out');
  try {
    const identity = await openKey(deps.client, key);
    const listed = functionList.safeParse(await call(deps.client, 'api_functions'));
    if (!listed.success) throw new DbError('unexpected');
    log('api.whoami', { key: prefixOf(key), outcome: 'ok' });
    return json(200, { data: { ...identity, functions: listed.data } });
  } catch (error) {
    const code = error instanceof DbError ? error.code : 'unavailable';
    log('api.whoami', { key: prefixOf(key), outcome: code });
    return fail(code);
  }
}

/**
 * The body of a call: empty is no arguments, anything else must be JSON under the size limit. A declared length over
 * the limit is refused before reading; a body that turns out longer is refused after.
 */
export async function readBody(request: Request): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return { ok: false, response: fail('too_large') };
  const text = await request.text().catch(() => null);
  if (text === null) return { ok: false, response: fail('invalid') };
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { ok: false, response: fail('too_large') };
  if (text.trim() === '') return { ok: true, body: undefined };
  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: fail('invalid') };
  }
}
