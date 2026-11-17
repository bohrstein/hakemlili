/**
 * POST /api/connections/:id/check as a plain function. The check runs here, on the server, because it needs our
 * credentials; the result is stored for the people of the organization to see (docs/architecture/bucket-access.md,
 * "Connection check").
 */
import { hasRole, type CheckFailure, type ConnectionCheckName, type RateLimiter, type Role } from '@hakemli/core';
import { DbError, type ConnectionCheck, type ConnectionRecord } from '@hakemli/db';
import { logEvent, type LogFields } from './log';

/** What the connector reports, narrowed to what is kept: no sample key, no free sentence. */
export type CheckOutcome =
  | { ok: true; passed: ConnectionCheckName[]; skipped: ConnectionCheckName[] }
  | { ok: false; failed: ConnectionCheckName; code: CheckFailure; passed: ConnectionCheckName[] };

export type CheckDeps = {
  userId(): Promise<string | null>;
  connection(id: string): Promise<(ConnectionRecord & { orgId: string }) | null>;
  /** The caller's role in an organization, or null. */
  roleIn(orgId: string): Promise<Role | null>;
  /** Runs the check, or null when this server has no credential source. */
  run: ((connection: ConnectionRecord) => Promise<CheckOutcome>) | null;
  record(id: string, check: ConnectionCheck): Promise<void>;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export function toCheck(outcome: CheckOutcome): ConnectionCheck {
  return outcome.ok
    ? { ok: true, passed: outcome.passed, skipped: outcome.skipped }
    : { ok: false, failed: outcome.failed, code: outcome.code, passed: outcome.passed, skipped: [] };
}

export async function checkConnectionRoute(id: string, deps: CheckDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const user = await deps.userId();
  if (!user) return json(401, { error: 'not signed in' });
  if (!UUID.test(id)) return json(400, { error: 'not a connection' });
  if (!deps.limiter.take(user, deps.now())) return Response.json({ error: 'too many requests' }, { status: 429, headers: { 'Retry-After': '60' } });

  try {
    const connection = await deps.connection(id);
    if (!connection) return json(404, { error: 'not found' });
    if (!hasRole(await deps.roleIn(connection.orgId), 'editor')) return json(403, { error: 'not allowed' });

    let check: ConnectionCheck;
    if (!deps.run) {
      check = { ok: false, failed: 'credentials', code: 'not_configured', passed: [], skipped: [] };
    } else {
      try {
        check = toCheck(await deps.run(connection));
      } catch (error) {
        const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'unknown';
        log('connection.check_failed', { connection: id, code });
        return json(503, { error: 'the check could not run' });
      }
    }
    await deps.record(id, check);
    return json(200, { check });
  } catch (error) {
    if (error instanceof DbError && error.code === 'forbidden') return json(403, { error: 'not allowed' });
    if (error instanceof DbError && error.code === 'signed_out') return json(401, { error: 'not signed in' });
    return json(503, { error: 'unavailable' });
  }
}
