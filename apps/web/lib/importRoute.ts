/**
 * The two routes of an import from the bucket, as plain functions (docs/product/content-model.md, "Manifest").
 *
 * - `beginBucketImport`: POST /api/datasets/:id/imports. Looks the manifest up with our credentials and opens an import
 *   of its size.
 * - `stepBucketImport`: POST /api/imports/:id/step. Reads the next range of the manifest and hands its lines to the
 *   database: one step per request, so no request outlives the platform's time limit. The browser asks for steps until
 *   the import is done.
 *
 * Both read the customer's bucket with our credentials, so both check the caller's role before touching it; the
 * database checks it again on every write. A manifest the browser holds needs neither route: the browser runs the
 * steps itself (packages/db/src/importer.ts).
 */
import { MANIFEST_LIMITS, hasRole, isValidStorageKey, type RateLimiter, type Role } from '@hakemli/core';
import { DbError, ImportError, type ConnectionRecord, type Dataset, type ImportCounts, type ImportCursor, type ImportRecord, type ReadRange, type StepResult } from '@hakemli/db';
import { z } from 'zod';
import { logEvent, type LogFields } from './log';

/** What this server can do with a bucket: the connector's two calls an import needs. */
export type ManifestReader = {
  head(connection: ConnectionRecord, key: string): Promise<{ size: number } | null>;
  readRange(connection: ConnectionRecord, key: string, range: { start: number; end: number }): Promise<Uint8Array>;
};

export type ImportDeps = {
  userId(): Promise<string | null>;
  dataset(id: string): Promise<Dataset | null>;
  connection(id: string): Promise<(ConnectionRecord & { orgId: string }) | null>;
  roleIn(orgId: string): Promise<Role | null>;
  /** Null when this server has no credential source. */
  reader: ManifestReader | null;
  begin(datasetId: string, input: { label: string; sourceRef: string; sourceSize: number }): Promise<string>;
  getImport(id: string): Promise<ImportRecord | null>;
  step(importId: string, read: ReadRange): Promise<StepResult>;
  fail(importId: string): Promise<void>;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

export type StepAnswer = { status: ImportRecord['status']; cursor: ImportCursor; sourceSize: number; counts: ImportCounts; done: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LABEL_LENGTH = 80;
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Connector refusals that will not change on a retry: the import is closed, so the dataset is free for the next one. */
const LASTING = new Set(['access_denied', 'not_found', 'wrong_region', 'invalid_key', 'invalid_connection', 'source_refused']);
const codeOf = (error: unknown): string => (typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'unknown');

/** The manifest's key: its path is relative to the connection's folder, like every path in it. */
export function manifestKey(prefix: string, path: string): string | null {
  const relative = path.trim();
  if (!isValidStorageKey(relative)) return null;
  const key = `${prefix}/${relative}`;
  return key.length <= 1024 ? key : null;
}

/** Answers for the database's refusals, shared by both routes. */
function refused(error: unknown): Response {
  if (error instanceof DbError) {
    if (error.code === 'forbidden') return json(403, { error: 'not allowed' });
    if (error.code === 'signed_out') return json(401, { error: 'not signed in' });
    if (error.code === 'in_use') return json(409, { error: 'an import is running', code: 'in_use' });
    if (error.code === 'invalid') return json(400, { error: 'invalid', code: 'invalid' });
    if (error.code === 'not_found') return json(404, { error: 'not found' });
  }
  if (error instanceof ImportError) {
    if (error.code === 'not_found') return json(404, { error: 'not found' });
    if (error.code === 'not_running') return json(409, { error: 'the import is not running', code: 'not_running' });
  }
  return json(503, { error: 'unavailable' });
}

/** The dataset's connection, if the caller may import into it. */
async function editableConnection(deps: ImportDeps, datasetId: string): Promise<Response | { dataset: Dataset; connection: ConnectionRecord & { orgId: string } }> {
  const dataset = await deps.dataset(datasetId);
  if (!dataset) return json(404, { error: 'not found' });
  if (!hasRole(await deps.roleIn(dataset.orgId), 'editor')) return json(403, { error: 'not allowed' });
  const connection = await deps.connection(dataset.connectionId);
  if (!connection || connection.orgId !== dataset.orgId) return json(404, { error: 'not found' });
  return { dataset, connection };
}

const beginBody = z.object({ label: z.string().trim().min(1).max(LABEL_LENGTH), path: z.string().max(1024) }).strict();

async function readBody(request: Request): Promise<z.infer<typeof beginBody> | null> {
  const body: unknown = await request.json().catch(() => null);
  const parsed = beginBody.safeParse(body);
  return parsed.success ? parsed.data : null;
}

export async function beginBucketImport(datasetId: string, request: Request, deps: ImportDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const user = await deps.userId();
  if (!user) return json(401, { error: 'not signed in' });
  if (!UUID.test(datasetId)) return json(400, { error: 'not a dataset' });
  if (!deps.limiter.take(user, deps.now())) return Response.json({ error: 'too many requests' }, { status: 429, headers: { 'Retry-After': '60' } });

  const body = await readBody(request);
  if (!body) return json(400, { error: 'invalid', code: 'invalid' });
  const { label } = body;

  try {
    const found = await editableConnection(deps, datasetId);
    if (found instanceof Response) return found;
    const key = manifestKey(found.connection.prefix, body.path);
    if (!key) return json(400, { error: 'not a path in this connection', code: 'bad_path' });
    if (!deps.reader) return json(503, { error: 'no bucket source', code: 'not_configured' });

    let head: { size: number } | null;
    try {
      head = await deps.reader.head(found.connection, key);
    } catch (error) {
      log('import.head_failed', { connection: found.connection.id, code: codeOf(error) });
      return json(502, { error: 'the bucket did not answer', code: codeOf(error) === 'access_denied' ? 'access_denied' : 'unreadable' });
    }
    if (!head) return json(404, { error: 'no such manifest', code: 'manifest_missing' });
    if (head.size > MANIFEST_LIMITS.fileBytes) return json(413, { error: 'the manifest is too large', code: 'too_large' });

    const id = await deps.begin(datasetId, { label, sourceRef: key, sourceSize: head.size });
    return json(201, { import: id, sourceSize: head.size });
  } catch (error) {
    return refused(error);
  }
}

export async function stepBucketImport(importId: string, deps: ImportDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const user = await deps.userId();
  if (!user) return json(401, { error: 'not signed in' });
  if (!UUID.test(importId)) return json(400, { error: 'not an import' });
  if (!deps.limiter.take(user, deps.now())) return Response.json({ error: 'too many requests' }, { status: 429, headers: { 'Retry-After': '60' } });

  try {
    const record = await deps.getImport(importId);
    if (!record) return json(404, { error: 'not found' });
    if (record.source !== 'bucket') return json(400, { error: 'not an import from the bucket' });
    const answer = (step: Pick<StepAnswer, 'status' | 'cursor' | 'counts' | 'done'>): Response => json(200, { ...step, sourceSize: record.sourceSize } satisfies StepAnswer);
    if (record.status !== 'running') return answer({ status: record.status, cursor: record.cursor, counts: record.counts, done: true });

    const found = await editableConnection(deps, record.datasetId);
    if (found instanceof Response) return found;
    if (!deps.reader) return json(503, { error: 'no bucket source', code: 'not_configured' });
    const reader = deps.reader;
    const read: ReadRange = (offset, length) => reader.readRange(found.connection, record.sourceRef, { start: offset, end: offset + length - 1 });

    try {
      const step = await deps.step(importId, read);
      return answer({ status: step.done ? 'done' : 'running', cursor: step.cursor, counts: step.counts, done: step.done });
    } catch (error) {
      if (error instanceof DbError || (error instanceof ImportError && error.code !== 'unreadable')) throw error;
      const code = codeOf(error);
      log('import.read_failed', { import: importId, code });
      // A manifest that is gone or refused stays that way: close the import. A hiccup leaves it open for a retry.
      if (error instanceof ImportError || LASTING.has(code)) {
        await deps.fail(importId).catch(() => undefined);
        return json(422, { error: 'the manifest could not be read', code: code === 'access_denied' ? 'access_denied' : 'unreadable', closed: true });
      }
      return json(503, { error: 'the bucket did not answer', code: 'unreadable', closed: false });
    }
  } catch (error) {
    return refused(error);
  }
}
