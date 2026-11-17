/**
 * The browser's side of an import. Both ways end in the same steps (packages/db/src/importer.ts):
 *
 * - A file on the person's computer: the browser reads it slice by slice and runs every step itself, as the person,
 *   against the database. Nothing passes through our server.
 * - A manifest in the bucket: our server reads it with our credentials, one step per request; the browser asks for the
 *   next step until the import is done.
 */
import { MANIFEST_LIMITS } from '@hakemli/core';
import { DbError, beginImport, failImport, runImport, type ImportCounts, type ImportCursor, type RpcClient } from '@hakemli/db';

export type ImportProgress = { cursor: ImportCursor; sourceSize: number; counts: ImportCounts };

/** Why an import did not finish, by name; the console has a sentence for each. */
export type ImportProblem = 'in_use' | 'bad_path' | 'manifest_missing' | 'too_large' | 'not_configured' | 'access_denied' | 'unreadable' | 'invalid' | 'forbidden' | 'signed_out' | 'stopped';

export type ImportOutcome = { ok: true; importId: string; counts: ImportCounts } | { ok: false; importId: string | null; problem: ImportProblem };

const PROBLEMS = new Set<ImportProblem>(['in_use', 'bad_path', 'manifest_missing', 'too_large', 'not_configured', 'access_denied', 'unreadable', 'invalid', 'forbidden', 'signed_out', 'stopped']);

/** A transient answer is asked again this many times, a little later each time, before the import is given up. */
const RETRIES = 3;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function problemOf(error: unknown): ImportProblem {
  if (error instanceof DbError) {
    if (error.code === 'in_use' || error.code === 'invalid' || error.code === 'forbidden' || error.code === 'signed_out') return error.code;
    return 'unreadable';
  }
  return 'unreadable';
}

/** Reads `length` bytes of a file from `offset`, without loading the rest of it. */
export function fileReader(file: Blob) {
  return async (offset: number, length: number): Promise<Uint8Array> => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
}

/** Imports a file the browser holds. `signal` stops it between steps; a stopped import is closed so the dataset is free. */
export async function importFile(
  client: RpcClient,
  datasetId: string,
  input: { label: string; file: File },
  { onProgress, signal }: { onProgress?: (progress: ImportProgress) => void; signal?: AbortSignal } = {},
): Promise<ImportOutcome> {
  const { file } = input;
  if (file.size > MANIFEST_LIMITS.fileBytes) return { ok: false, importId: null, problem: 'too_large' };
  let importId: string;
  try {
    // The name is shown in the list of imports; the file itself never leaves the browser.
    importId = await beginImport(client, datasetId, { label: input.label, source: 'upload', sourceRef: file.name.slice(0, 1024) || 'manifest.jsonl', sourceSize: file.size });
  } catch (error) {
    return { ok: false, importId: null, problem: problemOf(error) };
  }
  const stopped = new Error('stopped');
  try {
    const counts = await runImport(client, importId, fileReader(file), (step) => {
      onProgress?.({ cursor: step.cursor, sourceSize: file.size, counts: step.counts });
      if (signal?.aborted && !step.done) throw stopped;
    });
    return { ok: true, importId, counts };
  } catch (error) {
    await failImport(client, importId).catch(() => undefined);
    return { ok: false, importId, problem: error === stopped ? 'stopped' : problemOf(error) };
  }
}

type StepBody = { status: 'running' | 'done' | 'failed'; cursor: ImportCursor; sourceSize: number; counts: ImportCounts; done: boolean };

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const named = (body: Record<string, unknown>, fallback: ImportProblem): ImportProblem =>
  typeof body.code === 'string' && PROBLEMS.has(body.code as ImportProblem) ? (body.code as ImportProblem) : fallback;

/**
 * Imports a manifest in the dataset's bucket through our two routes. `failImport` closes an import the person stopped
 * (as the person, against the database: our server is not needed to give up).
 */
export async function importFromBucket(
  datasetId: string,
  input: { label: string; path: string },
  {
    fetch: fetchImpl = (...args) => globalThis.fetch(...args),
    close,
    onProgress,
    signal,
    pause = wait,
  }: { fetch?: typeof fetch; close: (importId: string) => Promise<void>; onProgress?: (progress: ImportProgress) => void; signal?: AbortSignal; pause?: (ms: number) => Promise<unknown> },
): Promise<ImportOutcome> {
  let begun: Response;
  try {
    begun = await fetchImpl(`/api/datasets/${encodeURIComponent(datasetId)}/imports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: input.label, path: input.path }),
    });
  } catch {
    return { ok: false, importId: null, problem: 'unreadable' };
  }
  const opened = await readJson(begun);
  if (begun.status === 401) return { ok: false, importId: null, problem: 'signed_out' };
  if (begun.status === 403) return { ok: false, importId: null, problem: 'forbidden' };
  if (!begun.ok || typeof opened.import !== 'string') return { ok: false, importId: null, problem: named(opened, 'unreadable') };
  const importId = opened.import;

  let failures = 0;
  for (;;) {
    if (signal?.aborted) {
      await close(importId).catch(() => undefined);
      return { ok: false, importId, problem: 'stopped' };
    }
    let response: Response | null = null;
    try {
      response = await fetchImpl(`/api/imports/${encodeURIComponent(importId)}/step`, { method: 'POST' });
    } catch {
      // The network dropped: the same as a 503 below.
    }
    const body = response ? await readJson(response) : {};
    if (response?.ok) {
      failures = 0;
      const step = body as unknown as StepBody;
      onProgress?.({ cursor: step.cursor, sourceSize: step.sourceSize, counts: step.counts });
      if (step.done) return step.status === 'done' ? { ok: true, importId, counts: step.counts } : { ok: false, importId, problem: 'stopped' };
      continue;
    }
    const status = response?.status ?? 0;
    // A step that failed before it wrote anything can simply be asked again: the database holds where to continue.
    if ((status === 0 || status === 503 || status === 429) && body.closed !== true && failures < RETRIES) {
      failures += 1;
      await pause(500 * 2 ** failures);
      continue;
    }
    if (body.closed !== true) await close(importId).catch(() => undefined);
    if (status === 401) return { ok: false, importId, problem: 'signed_out' };
    if (status === 403) return { ok: false, importId, problem: 'forbidden' };
    return { ok: false, importId, problem: named(body, 'unreadable') };
  }
}
