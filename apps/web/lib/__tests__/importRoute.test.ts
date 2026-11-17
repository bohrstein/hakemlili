import { createRateLimiter } from '@hakemli/core';
import { DbError, ImportError, type ConnectionRecord, type Dataset, type ImportRecord } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { beginBucketImport, manifestKey, stepBucketImport, type ImportDeps } from '../importRoute';

const DATASET = '22222222-2222-4222-8222-222222222222';
const CONNECTION_ID = '33333333-3333-4333-8333-333333333333';
const IMPORT = '44444444-4444-4444-8444-444444444444';
const ORG = '11111111-1111-4111-8111-111111111111';

const CONNECTION: ConnectionRecord & { orgId: string } = {
  id: CONNECTION_ID,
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
const DATASET_ROW: Dataset = { id: DATASET, orgId: ORG, connectionId: CONNECTION_ID, connectionName: 'Videos', connectionPrefix: 'exports', slug: 'videos', name: 'Videos', itemCount: 0, createdAt: '2026-11-15T08:00:00+00:00' };
const COUNTS = { lines: 0, imported: 0, updated: 0, rejected: 0, mismatched: 0, blind: 0 };
const RECORD: ImportRecord = {
  id: IMPORT,
  orgId: ORG,
  datasetId: DATASET,
  label: 'Kasım',
  source: 'bucket',
  sourceRef: 'exports/manifests/m.jsonl',
  sourceSize: 2000,
  status: 'running',
  cursor: { bytes: 0, lines: 0, skipping: false },
  counts: COUNTS,
  startedAt: '2026-11-15T08:00:00+00:00',
  finishedAt: null,
};

function deps(over: Partial<ImportDeps> = {}) {
  const head = vi.fn<NonNullable<ImportDeps['reader']>['head']>(async () => ({ size: 2000 }));
  const readRange = vi.fn<NonNullable<ImportDeps['reader']>['readRange']>(async (_c, _k, range) => new Uint8Array(range.end - range.start + 1));
  const begin = vi.fn<ImportDeps['begin']>(async () => IMPORT);
  const step = vi.fn<ImportDeps['step']>(async (_id, read) => {
    await read(0, 1000);
    return { cursor: { bytes: 1000, lines: 10, skipping: false }, counts: { ...COUNTS, lines: 10, imported: 10 }, done: false };
  });
  const fail = vi.fn<ImportDeps['fail']>(async () => undefined);
  const lines: string[] = [];
  const all: ImportDeps = {
    userId: async () => 'user-1',
    dataset: async () => DATASET_ROW,
    connection: async () => CONNECTION,
    roleIn: async () => 'editor',
    reader: { head, readRange },
    begin,
    getImport: async () => RECORD,
    step,
    fail,
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => 0,
    log: (event, fields) => lines.push(JSON.stringify({ event, ...fields })),
    ...over,
  };
  return { deps: all, head, readRange, begin, step, fail, lines };
}

const post = (body: unknown) => new Request('http://localhost/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('manifestKey', () => {
  it('puts a relative path under the connection\'s folder and refuses one that would leave it', () => {
    expect(manifestKey('exports', ' manifests/m.jsonl ')).toBe('exports/manifests/m.jsonl');
    for (const path of ['../m.jsonl', '/m.jsonl', 'a//b', 's3://b/m', 'a/./b', '', 'x'.repeat(1020)]) expect(manifestKey('exports', path)).toBeNull();
  });
});

describe('POST /api/datasets/:id/imports', () => {
  it('looks the manifest up with our credentials and opens an import of its size', async () => {
    const { deps: d, head, begin } = deps();
    const response = await beginBucketImport(DATASET, post({ label: ' Kasım ', path: 'manifests/m.jsonl' }), d);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ import: IMPORT, sourceSize: 2000 });
    expect(head).toHaveBeenCalledWith(CONNECTION, 'exports/manifests/m.jsonl');
    expect(begin).toHaveBeenCalledWith(DATASET, { label: 'Kasım', sourceRef: 'exports/manifests/m.jsonl', sourceSize: 2000 });
  });

  it('never touches the bucket for a viewer, a dataset it cannot see, or a path outside the folder', async () => {
    for (const over of [{ roleIn: async () => 'viewer' as const }, { dataset: async () => null }]) {
      const { deps: d, head } = deps(over);
      expect([403, 404]).toContain((await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), d)).status);
      expect(head).not.toHaveBeenCalled();
    }
    const outside = deps();
    const response = await beginBucketImport(DATASET, post({ label: 'x', path: '../other/m.jsonl' }), outside.deps);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'bad_path' });
    expect(outside.head).not.toHaveBeenCalled();
  });

  it('names a missing manifest, one too large, and a server without a bucket source', async () => {
    const missing = await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), deps({ reader: { head: async () => null, readRange: async () => new Uint8Array() } }).deps);
    expect([missing.status, (await missing.json()).code]).toEqual([404, 'manifest_missing']);
    const large = await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), deps({ reader: { head: async () => ({ size: 268_435_457 }), readRange: async () => new Uint8Array() } }).deps);
    expect([large.status, (await large.json()).code]).toEqual([413, 'too_large']);
    const none = await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), deps({ reader: null }).deps);
    expect([none.status, (await none.json()).code]).toEqual([503, 'not_configured']);
  });

  it('answers 409 when an import of the dataset is running, and 400 for a body that is not one', async () => {
    const running = deps({ begin: async () => Promise.reject(new DbError('in_use')) });
    const response = await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), running.deps);
    expect([response.status, (await response.json()).code]).toEqual([409, 'in_use']);
    for (const body of [{}, { label: '', path: 'm.jsonl' }, { label: '   ', path: 'm.jsonl' }, { label: 'x'.repeat(81), path: 'm' }, { label: 'x', path: 3 }, { label: 'x', path: 'm', size: 1 }]) {
      expect((await beginBucketImport(DATASET, post(body), deps().deps)).status).toBe(400);
    }
    expect((await beginBucketImport(DATASET, new Request('http://localhost/api', { method: 'POST', body: '{' }), deps().deps)).status).toBe(400);
  });

  it('answers 401 without a session, 400 for an id that is not one, and 429 past the budget', async () => {
    expect((await beginBucketImport(DATASET, post({}), deps({ userId: async () => null }).deps)).status).toBe(401);
    expect((await beginBucketImport('nope', post({}), deps().deps)).status).toBe(400);
    const tight = deps({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), tight.deps);
    expect((await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), tight.deps)).status).toBe(429);
  });

  it('does not log the bucket\'s answer, only its code', async () => {
    const failing = deps({ reader: { head: async () => Promise.reject(Object.assign(new Error('https://example-bucket.s3.amazonaws.com/exports/m.jsonl?X-Amz-Signature=abc'), { code: 'access_denied' })), readRange: async () => new Uint8Array() } });
    const response = await beginBucketImport(DATASET, post({ label: 'x', path: 'm.jsonl' }), failing.deps);
    expect([response.status, (await response.json()).code]).toEqual([502, 'access_denied']);
    expect(failing.lines.join('\n')).not.toMatch(/amazonaws|Signature|m\.jsonl/);
  });
});

describe('POST /api/imports/:id/step', () => {
  it('reads the next range of the manifest at its key and answers the progress', async () => {
    const { deps: d, readRange, step } = deps();
    const response = await stepBucketImport(IMPORT, d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'running', cursor: { bytes: 1000, lines: 10, skipping: false }, sourceSize: 2000, counts: { ...COUNTS, lines: 10, imported: 10 }, done: false });
    expect(step).toHaveBeenCalledWith(IMPORT, expect.any(Function));
    expect(readRange).toHaveBeenCalledWith(CONNECTION, 'exports/manifests/m.jsonl', { start: 0, end: 999 });
  });

  it('answers a finished import without reading, and refuses an uploaded one', async () => {
    const finished = deps({ getImport: async () => ({ ...RECORD, status: 'done', counts: { ...COUNTS, lines: 5 } }) });
    const response = await stepBucketImport(IMPORT, finished.deps);
    expect(await response.json()).toMatchObject({ status: 'done', done: true, counts: { lines: 5 } });
    expect(finished.step).not.toHaveBeenCalled();
    expect((await stepBucketImport(IMPORT, deps({ getImport: async () => ({ ...RECORD, source: 'upload' }) }).deps)).status).toBe(400);
  });

  it('never reads for a viewer, or for an import the caller cannot see', async () => {
    const viewer = deps({ roleIn: async () => 'viewer' });
    expect((await stepBucketImport(IMPORT, viewer.deps)).status).toBe(403);
    expect(viewer.step).not.toHaveBeenCalled();
    const hidden = deps({ getImport: async () => null });
    expect((await stepBucketImport(IMPORT, hidden.deps)).status).toBe(404);
    expect(hidden.step).not.toHaveBeenCalled();
  });

  it('closes the import when the manifest is gone or refused, and leaves it open after a hiccup', async () => {
    const gone = deps({ step: async () => Promise.reject(Object.assign(new Error('x'), { code: 'not_found' })) });
    const answer = await stepBucketImport(IMPORT, gone.deps);
    expect([answer.status, await answer.json()]).toEqual([422, { error: 'the manifest could not be read', code: 'unreadable', closed: true }]);
    expect(gone.fail).toHaveBeenCalledWith(IMPORT);

    const hiccup = deps({ step: async () => Promise.reject(Object.assign(new Error('x'), { code: 'upstream_failed' })) });
    const retry = await stepBucketImport(IMPORT, hiccup.deps);
    expect([retry.status, (await retry.json()).closed]).toEqual([503, false]);
    expect(hiccup.fail).not.toHaveBeenCalled();

    const empty = deps({ step: async () => Promise.reject(new ImportError('unreadable')) });
    expect((await stepBucketImport(IMPORT, empty.deps)).status).toBe(422);
    expect(empty.fail).toHaveBeenCalled();
  });

  it('passes the database\'s refusals on by name', async () => {
    const stopped = deps({ step: async () => Promise.reject(new ImportError('not_running')) });
    expect((await stepBucketImport(IMPORT, stopped.deps)).status).toBe(409);
    expect(stopped.fail).not.toHaveBeenCalled();
    expect((await stepBucketImport(IMPORT, deps({ step: async () => Promise.reject(new DbError('forbidden')) }).deps)).status).toBe(403);
    expect((await stepBucketImport(IMPORT, deps({ step: async () => Promise.reject(new DbError('signed_out')) }).deps)).status).toBe(401);
  });
});
