import { beginImport, failImport, runImport } from '@hakemli/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fileReader, importFile, importFromBucket } from '../importClient';

vi.mock('@hakemli/db', async (original) => ({
  ...(await original<typeof import('@hakemli/db')>()),
  beginImport: vi.fn(),
  runImport: vi.fn(),
  failImport: vi.fn(async () => undefined),
}));

const COUNTS = { lines: 3, imported: 3, updated: 0, rejected: 0, mismatched: 0, blind: 0 };
const client = { rpc: vi.fn() };
const IMPORT = '44444444-4444-4444-8444-444444444444';

beforeEach(() => vi.clearAllMocks());

describe('fileReader', () => {
  it('reads only the asked range of a file', async () => {
    const read = fileReader(new Blob(['abcdefgh']));
    expect(new TextDecoder().decode(await read(2, 3))).toBe('cde');
    expect(new TextDecoder().decode(await read(6, 10))).toBe('gh');
  });
});

describe('importFile', () => {
  it('opens an upload import of the file\'s size and runs it to the end', async () => {
    vi.mocked(beginImport).mockResolvedValue(IMPORT);
    vi.mocked(runImport).mockResolvedValue(COUNTS);
    const file = new File(['{"id":"a"}\n'], 'november.jsonl');
    expect(await importFile(client, 'd', { label: 'Kasım', file })).toEqual({ ok: true, importId: IMPORT, counts: COUNTS });
    expect(beginImport).toHaveBeenCalledWith(client, 'd', { label: 'Kasım', source: 'upload', sourceRef: 'november.jsonl', sourceSize: file.size });
  });

  it('refuses a file over 256 MB before asking the database', async () => {
    const file = new File([], 'big.jsonl');
    Object.defineProperty(file, 'size', { value: 268_435_457 });
    expect(await importFile(client, 'd', { label: 'x', file })).toEqual({ ok: false, importId: null, problem: 'too_large' });
    expect(beginImport).not.toHaveBeenCalled();
  });

  it('closes an import that was stopped between steps', async () => {
    vi.mocked(beginImport).mockResolvedValue(IMPORT);
    const controller = new AbortController();
    vi.mocked(runImport).mockImplementation(async (_c, _id, _read, onStep) => {
      controller.abort();
      onStep?.({ cursor: { bytes: 10, lines: 1, skipping: false }, counts: COUNTS, done: false });
      return COUNTS;
    });
    const outcome = await importFile(client, 'd', { label: 'x', file: new File(['x'], 'm.jsonl') }, { signal: controller.signal });
    expect(outcome).toEqual({ ok: false, importId: IMPORT, problem: 'stopped' });
    expect(failImport).toHaveBeenCalledWith(client, IMPORT);
  });
});

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const step = (bytes: number, done = false, status = done ? 'done' : 'running') => ({ status, cursor: { bytes, lines: bytes / 10, skipping: false }, sourceSize: 100, counts: COUNTS, done });

describe('importFromBucket', () => {
  it('opens the import, then asks for steps until it is done', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(201, { import: IMPORT, sourceSize: 100 })).mockResolvedValueOnce(reply(200, step(60))).mockResolvedValueOnce(reply(200, step(100, true)));
    const seen: number[] = [];
    const outcome = await importFromBucket('d', { label: 'x', path: 'm.jsonl' }, { fetch, close: vi.fn(), onProgress: (p) => seen.push(p.cursor.bytes) });
    expect(outcome).toEqual({ ok: true, importId: IMPORT, counts: COUNTS });
    expect(seen).toEqual([60, 100]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/datasets/d/imports', `/api/imports/${IMPORT}/step`, `/api/imports/${IMPORT}/step`]);
  });

  it('asks again after a hiccup, and gives up and closes the import after three', async () => {
    const close = vi.fn(async () => undefined);
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(reply(201, { import: IMPORT }))
      .mockResolvedValueOnce(reply(503, { code: 'unreadable', closed: false }))
      .mockResolvedValueOnce(reply(200, step(100, true)));
    expect(await importFromBucket('d', { label: 'x', path: 'm' }, { fetch, close, pause: async () => undefined })).toMatchObject({ ok: true });

    fetch.mockReset().mockResolvedValueOnce(reply(201, { import: IMPORT })).mockResolvedValue(reply(503, { code: 'unreadable', closed: false }));
    expect(await importFromBucket('d', { label: 'x', path: 'm' }, { fetch, close, pause: async () => undefined })).toEqual({ ok: false, importId: IMPORT, problem: 'unreadable' });
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(close).toHaveBeenCalledWith(IMPORT);
  });

  it('names why an import could not open, and does not close one the server closed', async () => {
    const close = vi.fn(async () => undefined);
    const missing = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply(404, { code: 'manifest_missing' }));
    expect(await importFromBucket('d', { label: 'x', path: 'm' }, { fetch: missing, close })).toEqual({ ok: false, importId: null, problem: 'manifest_missing' });
    const strange = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply(400, { code: '<script>' }));
    expect(await importFromBucket('d', { label: 'x', path: 'm' }, { fetch: strange, close })).toMatchObject({ problem: 'unreadable' });
    const refused = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(201, { import: IMPORT })).mockResolvedValueOnce(reply(422, { code: 'access_denied', closed: true }));
    expect(await importFromBucket('d', { label: 'x', path: 'm' }, { fetch: refused, close })).toEqual({ ok: false, importId: IMPORT, problem: 'access_denied' });
    expect(close).not.toHaveBeenCalled();
  });

  it('closes the import when the person stops it', async () => {
    const close = vi.fn(async () => undefined);
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(201, { import: IMPORT })).mockImplementationOnce(async () => {
      controller.abort();
      return reply(200, step(50));
    });
    expect(await importFromBucket('d', { label: 'x', path: 'm' }, { fetch, close, signal: controller.signal })).toEqual({ ok: false, importId: IMPORT, problem: 'stopped' });
    expect(close).toHaveBeenCalledWith(IMPORT);
  });
});
