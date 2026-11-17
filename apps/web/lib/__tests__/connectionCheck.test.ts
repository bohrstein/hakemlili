import { createRateLimiter } from '@hakemli/core';
import { DbError, type ConnectionRecord } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { checkConnectionRoute, toCheck, type CheckDeps } from '../connectionCheck';

const ID = '33333333-3333-4333-8333-333333333333';
const ORG = '11111111-1111-4111-8111-111111111111';
const CONNECTION: ConnectionRecord & { orgId: string } = {
  id: ID,
  provider: 's3',
  orgId: ORG,
  name: 'Videos',
  bucket: 'example-bucket',
  region: 'eu-central-1',
  prefix: 'exports',
  roleArn: null,
  externalId: 'hk_0123456789abcdef0123456789abcdef',
  lastCheck: null,
  checkedAt: null,
  createdAt: '2026-11-15T08:00:00+00:00',
};

function deps(over: Partial<CheckDeps> = {}) {
  const record = vi.fn<CheckDeps['record']>(async () => undefined);
  const run = vi.fn<NonNullable<CheckDeps['run']>>(async () => ({ ok: true, passed: ['credentials', 'list'], skipped: ['cors'] }));
  const lines: string[] = [];
  const all: CheckDeps = {
    userId: async () => 'user-1',
    connection: async () => CONNECTION,
    roleIn: async () => 'editor',
    run,
    record,
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => 0,
    log: (event, fields) => lines.push(JSON.stringify({ event, ...fields })),
    ...over,
  };
  return { deps: all, record, run, lines };
}

describe('POST /api/connections/:id/check', () => {
  it('runs the check, stores what is kept and returns it', async () => {
    const { deps: d, record, run } = deps();
    const response = await checkConnectionRoute(ID, d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ check: { ok: true, passed: ['credentials', 'list'], skipped: ['cors'] } });
    expect(run).toHaveBeenCalledWith(CONNECTION);
    expect(record).toHaveBeenCalledWith(ID, { ok: true, passed: ['credentials', 'list'], skipped: ['cors'] });
  });

  it('answers 401 without a session and 400 for an id that is not one', async () => {
    expect((await checkConnectionRoute(ID, deps({ userId: async () => null }).deps)).status).toBe(401);
    expect((await checkConnectionRoute('nope', deps().deps)).status).toBe(400);
  });

  it('answers 404 for a connection the caller cannot see, and 403 for a viewer who can', async () => {
    const hidden = deps({ connection: async () => null });
    expect((await checkConnectionRoute(ID, hidden.deps)).status).toBe(404);
    expect(hidden.run).not.toHaveBeenCalled();
    const viewer = deps({ roleIn: async () => 'viewer' });
    expect((await checkConnectionRoute(ID, viewer.deps)).status).toBe(403);
    expect(viewer.run).not.toHaveBeenCalled();
  });

  it('names a server without a credential source as a failed check, not as an error', async () => {
    const { deps: d, record } = deps({ run: null });
    const response = await checkConnectionRoute(ID, d);
    expect(response.status).toBe(200);
    expect((await response.json()).check).toEqual({ ok: false, failed: 'credentials', code: 'not_configured', passed: [], skipped: [] });
    expect(record).toHaveBeenCalled();
  });

  it('answers 503 when the check itself cannot run, with a log line that holds no detail of the bucket', async () => {
    const { deps: d, lines, record } = deps({ run: async () => Promise.reject(Object.assign(new Error('https://example-bucket.s3.amazonaws.com/x?sig'), { code: 'invalid_options' })) });
    expect((await checkConnectionRoute(ID, d)).status).toBe(503);
    expect(record).not.toHaveBeenCalled();
    expect(lines.map((line) => JSON.parse(line))).toEqual([{ event: 'connection.check_failed', connection: ID, code: 'invalid_options' }]);
  });

  it('answers 403 when the database refuses to store the result', async () => {
    expect((await checkConnectionRoute(ID, deps({ record: async () => Promise.reject(new DbError('forbidden')) }).deps)).status).toBe(403);
  });

  it('answers 429 when one person checks too often', async () => {
    const { deps: d } = deps({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    expect((await checkConnectionRoute(ID, d)).status).toBe(200);
    expect((await checkConnectionRoute(ID, d)).status).toBe(429);
  });
});

describe('toCheck', () => {
  it('keeps the failed step and its reason, and nothing else', () => {
    expect(toCheck({ ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials'] })).toEqual({ ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials'], skipped: [] });
  });
});
