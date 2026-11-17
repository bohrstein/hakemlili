import { describe, expect, it } from 'vitest';
import { saveConnection } from '../connections';
import { beginImport, createDataset, getImport, listItems } from '../datasets';
import { CHUNK_BYTES, ImportError, importStep, runImport } from '../importer';
import { inTx, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);

/** A manifest of `n` items of about 400 bytes each, like a real one. */
function manifest(n: number, variant = 'model-a'): Uint8Array {
  const lines: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const id = `p-${String(i).padStart(5, '0')}`;
    lines.push(
      JSON.stringify({
        id,
        case: `c-${Math.floor(i / 2)}`,
        variant: i % 2 ? 'model-b' : variant,
        output: [{ type: 'video', path: `runs/v/${id}.mp4` }],
        inputs: [{ role: 'prompt', type: 'text', text: `Kısa bir istem ${i}: rüzgârlı bir sahilde uçan kırmızı bir uçurtma.` }],
        fields: { family: ['ugc', 'cinematic', 'product'][i % 3], duration_s: (i % 10) + 1, language: 'tr' },
      }),
    );
  }
  return new TextEncoder().encode(`${lines.join('\n')}\n`);
}

async function dataset(t: Tx): Promise<string> {
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  return createDataset(t.rpc, org, connection, 'Videos');
}

describe('importStep', () => {
  it('imports 10,000 lines in steps that each stay far inside a function\'s time limit, and again without duplicates', () =>
    inTx(async (t) => {
      const id = await dataset(t);
      const bytes = manifest(10_000);
      const timings: number[] = [];

      const first = await beginImport(t.rpc, id, { label: 'Kasım', source: 'upload', sourceRef: 'manifest.jsonl', sourceSize: bytes.length });
      let started = performance.now();
      const counts = await runImport(t.rpc, first, read(bytes), () => {
        timings.push(performance.now() - started);
        started = performance.now();
      });
      expect(counts).toMatchObject({ lines: 10_000, imported: 10_000, updated: 0, rejected: 0, mismatched: 0 });
      // A thousand lines a step, then one step to finish.
      expect(timings).toHaveLength(11);
      // A serverless function may run for 10 s on the smallest plan; each step must leave most of that unused.
      expect(Math.max(...timings)).toBeLessThan(5_000);

      const again = await beginImport(t.rpc, id, { label: 'Kasım, yeniden', source: 'upload', sourceRef: 'manifest.jsonl', sourceSize: bytes.length });
      expect(await runImport(t.rpc, again, read(bytes))).toMatchObject({ imported: 0, updated: 10_000, rejected: 0 });
      expect(await t.count('public.items', 'dataset_id = $1', [id])).toBe(10_000);
      expect(await t.count('public.item_parts p join public.items i on i.id = p.item_id', 'i.dataset_id = $1', [id])).toBe(20_000);
    }), 120_000);

  it('continues from the cursor the database holds, so a retried step does not import a range twice', () =>
    inTx(async (t) => {
      const id = await dataset(t);
      const bytes = manifest(1500);
      const job = await beginImport(t.rpc, id, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
      const step = await importStep(t.rpc, job, read(bytes));
      expect(step).toMatchObject({ done: false, cursor: { lines: 1000 } });
      // The caller lost the answer and asks again: the next step starts at line 1001, not 1.
      const next = await importStep(t.rpc, job, read(bytes));
      expect(next.cursor.lines).toBe(1500);
      expect(next.counts).toMatchObject({ imported: 1500, rejected: 0 });
      expect((await importStep(t.rpc, job, read(bytes))).done).toBe(true);
      expect((await getImport(t.rpc, job))?.status).toBe('done');
    }));

  it('reads a range no larger than one chunk, and only up to the end of the file', () =>
    inTx(async (t) => {
      const id = await dataset(t);
      const bytes = manifest(10);
      const asked: [number, number][] = [];
      const job = await beginImport(t.rpc, id, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
      await runImport(t.rpc, job, async (offset, length) => {
        asked.push([offset, length]);
        return bytes.subarray(offset, offset + length);
      });
      expect(asked).toEqual([[0, bytes.length]]);
      expect(bytes.length).toBeLessThan(CHUNK_BYTES);
      expect((await listItems(t.rpc, id)).length).toBe(10);
    }));

  it('stops on an import that is not running, or a source that returns nothing', () =>
    inTx(async (t) => {
      const id = await dataset(t);
      const job = await beginImport(t.rpc, id, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 100 });
      await expect(importStep(t.rpc, job, async () => new Uint8Array(0))).rejects.toMatchObject({ code: 'unreadable' });
      await expect(importStep(t.rpc, '00000000-0000-4000-8000-000000000000', read(new Uint8Array(1)))).rejects.toBeInstanceOf(ImportError);
    }));
});
