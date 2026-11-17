/**
 * Runs an import, one step at a time (docs/product/content-model.md, "Manifest"; migration 0004). A step reads one byte
 * range of the manifest, parses the complete lines in it with packages/core/src/manifest, and hands them to the
 * database in one call, so a step either lands whole or not at all. Where to read next is asked of the database
 * first: a step that is retried after a lost answer continues from what was stored, not from a stale cursor.
 *
 * The same step runs in the browser for an uploaded file (looped by `runImport`) and on our server for a manifest in
 * the bucket (one step per request, so no request outlives the platform's time limit).
 */
import { MANIFEST_LIMITS, readManifestChunk } from '@hakemli/core';
import { finishImport, getImport, sendImportBatch, type ImportCounts, type ImportCursor, type ImportRow } from './datasets';
import type { RpcClient } from './rpc';

/** Bytes read per step. Larger than the longest line a manifest may hold, so every step has at least one line. */
export const CHUNK_BYTES = 2 * MANIFEST_LIMITS.lineBytes;
/** Lines per step: the database takes at most 1,000 rows and 1,000 problems in one call. */
export const LINES_PER_STEP = 1000;

/** Reads `length` bytes of the manifest from `offset` (fewer only at its end). */
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;

export type StepResult = { cursor: ImportCursor; counts: ImportCounts; done: boolean };

export class ImportError extends Error {
  readonly code: 'not_found' | 'not_running' | 'unreadable';

  constructor(code: 'not_found' | 'not_running' | 'unreadable') {
    super(`import: ${code}`);
    this.name = 'ImportError';
    this.code = code;
  }
}

/** The end of the `n`th newline in `bytes`, or -1 when there are fewer. */
function afterNthNewline(bytes: Uint8Array, n: number): number {
  let seen = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0a) {
      seen += 1;
      if (seen === n) return i + 1;
    }
  }
  return -1;
}

/** One step of the import `importId`: the next range of lines, or, when the whole manifest is read, the finish. */
export async function importStep(client: RpcClient, importId: string, read: ReadRange): Promise<StepResult> {
  const record = await getImport(client, importId);
  if (!record) throw new ImportError('not_found');
  if (record.status !== 'running') throw new ImportError('not_running');
  const { cursor, sourceSize } = record;

  if (cursor.bytes >= sourceSize) {
    return { cursor, counts: await finishImport(client, importId), done: true };
  }

  let bytes = await read(cursor.bytes, Math.min(CHUNK_BYTES, sourceSize - cursor.bytes));
  if (bytes.length === 0) throw new ImportError('unreadable');
  let atEnd = cursor.bytes + bytes.length >= sourceSize;
  // At most a thousand lines per step: cut right after the thousandth newline.
  const cut = afterNthNewline(bytes, LINES_PER_STEP);
  if (cut > 0 && cut < bytes.length) {
    bytes = bytes.subarray(0, cut);
    atEnd = false;
  }

  const chunk = readManifestChunk(bytes, { firstLine: cursor.lines + 1, atStart: cursor.bytes === 0, atEnd, skipping: cursor.skipping });
  if (chunk.consumed === 0) throw new ImportError('unreadable');

  const rows: ImportRow[] = [];
  const problems: { line: number; code: string; at?: string }[] = [];
  for (const parsed of chunk.lines) {
    if ('item' in parsed) rows.push({ line: parsed.line, ...parsed.item });
    else problems.push({ line: parsed.problem.line, code: parsed.problem.code, ...(parsed.problem.at ? { at: parsed.problem.at } : {}) });
  }
  const next: ImportCursor = { bytes: cursor.bytes + chunk.consumed, lines: cursor.lines + chunk.linesRead, skipping: chunk.skipping };
  const counts = await sendImportBatch(client, importId, { rows, problems, cursor: next });
  return { cursor: next, counts, done: false };
}

/** Runs an import to its end, step after step. For a file the browser holds; `onStep` reports progress. */
export async function runImport(client: RpcClient, importId: string, read: ReadRange, onStep?: (step: StepResult) => void): Promise<ImportCounts> {
  for (;;) {
    const step = await importStep(client, importId, read);
    onStep?.(step);
    if (step.done) return step.counts;
  }
}
