import { describe, expect, it } from 'vitest';
import { beginImport, createDataset, failImport, finishImport, getDataset, listDatasets, listFields, listImportProblems, listImports, listItems, sendImportBatch } from '../../src/datasets';
import { saveConnection, removeConnection } from '../../src/connections';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const manifest = (...items: unknown[]) => new TextEncoder().encode(`${items.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n')}\n`);
const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);

const ITEM = {
  id: 'p-0412-a',
  case: 'p-0412',
  variant: 'model-a',
  output: [{ type: 'video', path: 'runs/a/p-0412.mp4' }],
  inputs: [
    { role: 'prompt', type: 'text', text: 'A woman explains the product in a kitchen.' },
    { role: 'first_frame', type: 'image', path: 'refs/p-0412.jpg' },
  ],
  fields: { family: 'ugc', duration_s: 8, language: 'tr', reviewed: false, tags: ['a', 'b'], shot_on: '2026-11-02', note: 'x'.repeat(80) },
};

type Setup = { org: string; editor: Person; connection: string; dataset: string };

/** An organization with an editor, a connection on folder `exports` and a dataset, acting as the editor. */
async function setup(t: Tx, slug = 'acme'): Promise<Setup> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Video çıktıları');
  return { org, editor, connection, dataset };
}

async function importUpload(t: Tx, dataset: string, bytes: Uint8Array, label = 'Kasım') {
  const id = await beginImport(t.rpc, dataset, { label, source: 'upload', sourceRef: 'manifest.jsonl', sourceSize: bytes.length });
  return { id, counts: await runImport(t.rpc, id, read(bytes)) };
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

describe('datasets', () => {
  it('are made by editors on their own connections, with a slug from the name', () =>
    inTx(async (t) => {
      const { org, connection, dataset } = await setup(t);
      expect((await getDataset(t.rpc, dataset))?.slug).toBe('video-ciktilari');
      const second = await createDataset(t.rpc, org, connection, 'Video çıktıları');
      expect((await getDataset(t.rpc, second))?.slug).toBe('video-ciktilari-2');
      expect((await listDatasets(t.rpc, org)).map((d) => d.connectionName)).toEqual(['Videos', 'Videos']);
    }));

  it('cannot be made by a viewer, or on a connection of another organization', () =>
    inTx(async (t) => {
      const a = await setup(t, 'acme');
      const b = await setup(t, 'globex');
      await t.as(a.editor);
      expect(await codeOf(createDataset(t.rpc, a.org, b.connection, 'Theirs'))).toBe('not_found');
      await t.admin();
      const viewer = await t.memberOf(a.org, 'viewer@acme.test', 'viewer');
      await t.as(viewer);
      expect(await codeOf(createDataset(t.rpc, a.org, a.connection, 'Mine'))).toBe('forbidden');
    }));

  it('show a member of another organization nothing: no dataset, item, part, import, problem or field', () =>
    inTx(async (t) => {
      const a = await setup(t, 'acme');
      await importUpload(t, a.dataset, manifest(ITEM, '{bad'));
      const b = await setup(t, 'globex');
      await t.as(b.editor);
      for (const table of ['datasets', 'items', 'item_parts', 'imports', 'import_problems', 'dataset_fields']) {
        expect(await t.count(`public.${table}`, `org_id = $1`, [a.org])).toBe(0);
      }
      expect(await getDataset(t.rpc, a.dataset)).toBeNull();
      expect(await listItems(t.rpc, a.dataset)).toEqual([]);
      expect(await listImports(t.rpc, a.dataset)).toEqual([]);
      expect(await codeOf(listDatasets(t.rpc, a.org))).toBe('forbidden');
      await t.anon();
      expect(await t.errorOf(`select * from public.items`)).toBe(DENIED);
      expect(await t.errorOf(`select * from public.console_items($1, null, 10)`, [a.dataset])).toBe(DENIED);
    }));

  it('never let a member write a row directly', () =>
    inTx(async (t) => {
      const a = await setup(t);
      expect(await t.errorOf(`insert into public.items (org_id, dataset_id, external_id) values ($1, $2, 'x')`, [a.org, a.dataset])).toBe(DENIED);
      expect(await t.errorOf(`update public.datasets set name = 'x' where id = $1`, [a.dataset])).toBe(DENIED);
      expect(await t.errorOf(`delete from public.imports`)).toBe(DENIED);
    }));
});

describe('importing', () => {
  it('turns lines into items with their parts under the connection\'s folder, and reports the lines it rejects', () =>
    inTx(async (t) => {
      const { dataset, connection } = await setup(t);
      const { id, counts } = await importUpload(t, dataset, manifest(ITEM, '{not json', { id: 'p-2', output: [{ type: 'image', path: '../escape.png' }] }, { id: 'p-3', extra: 1 }));
      expect(counts).toMatchObject({ lines: 4, imported: 1, updated: 0, rejected: 3 });
      expect(await listImportProblems(t.rpc, id)).toEqual([
        { line: 2, code: 'json', at: null },
        { line: 3, code: 'bad_path', at: 'output.0.path' },
        { line: 4, code: 'unknown_key', at: 'extra' },
      ]);
      const [item] = await listItems(t.rpc, dataset);
      expect(item).toMatchObject({ id: 'p-0412-a', case: 'p-0412', variant: 'model-a', fields: ITEM.fields });
      expect(item?.parts).toEqual([
        { slot: 'output', position: 0, role: null, modality: 'video', storageKey: 'exports/runs/a/p-0412.mp4', source: connection, text: null, format: null, mime: null },
        { slot: 'input', position: 0, role: 'prompt', modality: 'text', storageKey: null, source: null, text: 'A woman explains the product in a kitchen.', format: null, mime: null },
        { slot: 'input', position: 1, role: 'first_frame', modality: 'image', storageKey: 'exports/refs/p-0412.jpg', source: connection, text: null, format: null, mime: null },
      ]);
    }));

  it('infers each new field\'s type and offers short repeated values as breakdowns', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importUpload(t, dataset, manifest(ITEM, { ...ITEM, id: 'p-0412-b', variant: 'model-b', fields: { ...ITEM.fields, duration_s: 5, family: 'cinematic', note: null } }));
      const fields = Object.fromEntries((await listFields(t.rpc, dataset)).map((f) => [f.key, f]));
      expect(Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.type]))).toEqual({
        duration_s: 'number',
        family: 'category',
        language: 'category',
        note: 'text',
        reviewed: 'boolean',
        shot_on: 'date',
        tags: 'list',
      });
      expect(fields.family).toMatchObject({ distinctCount: 2, isDimension: true, visibility: 'hidden', confirmed: false });
    }));

  it('lists a dataset\'s imports newest first, with their source and counts', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      const first = await importUpload(t, dataset, manifest(ITEM, '{bad'), 'Ekim');
      const second = await importUpload(t, dataset, manifest(ITEM), 'Kasım');
      // Both started inside one transaction: their times are equal, so the order falls back on nothing but the time.
      await t.admin();
      await t.rows(`update public.imports set started_at = started_at - interval '1 hour' where id = $1`, [first.id]);
      await t.as((await t.rows<{ id: string; email: string }>(`select id, email from auth.users where email = 'editor@acme.test'`))[0] as Person);
      const imports = await listImports(t.rpc, dataset);
      expect(imports.map((m) => [m.id, m.label, m.source, m.sourceRef, m.status])).toEqual([
        [second.id, 'Kasım', 'upload', 'manifest.jsonl', 'done'],
        [first.id, 'Ekim', 'upload', 'manifest.jsonl', 'done'],
      ]);
      expect(imports[1]?.counts).toMatchObject({ lines: 2, imported: 1, rejected: 1 });
      expect(imports[0]?.counts).toMatchObject({ lines: 1, imported: 0, updated: 1 });
    }));

  it('updates an item imported again instead of adding a second one, and replaces its parts', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importUpload(t, dataset, manifest(ITEM));
      const changed = { ...ITEM, fields: { ...ITEM.fields, duration_s: 9 }, output: [{ type: 'video', path: 'runs/a/p-0412-v2.mp4' }], inputs: [] };
      const { counts } = await importUpload(t, dataset, manifest(changed), 'Kasım, ikinci');
      expect(counts).toMatchObject({ imported: 0, updated: 1, rejected: 0 });
      const items = await listItems(t.rpc, dataset);
      expect(items).toHaveLength(1);
      expect(items[0]?.fields.duration_s).toBe(9);
      expect(items[0]?.parts.map((p) => p.storageKey)).toEqual(['exports/runs/a/p-0412-v2.mp4']);
    }));

  it('reports the same id twice in one import on the later line', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      // Two batches apart, so the database sees it and not the parser.
      const id = await beginImport(t.rpc, dataset, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 100 });
      await sendImportBatch(t.rpc, id, { rows: [{ line: 1, id: 'same' }], problems: [], cursor: { bytes: 50, lines: 1, skipping: false } });
      const counts = await sendImportBatch(t.rpc, id, { rows: [{ line: 2, id: 'same' }], problems: [], cursor: { bytes: 100, lines: 2, skipping: false } });
      expect(counts).toMatchObject({ imported: 1, rejected: 1 });
      expect(await listImportProblems(t.rpc, id)).toEqual([{ line: 2, code: 'duplicate_id', at: null }]);
    }));

  it('keeps and reports a value that does not fit its field\'s type', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importUpload(t, dataset, manifest(ITEM));
      const { id, counts } = await importUpload(t, dataset, manifest({ ...ITEM, id: 'p-9', fields: { duration_s: 'eight', family: 'ugc' } }), 'ikinci');
      expect(counts).toMatchObject({ imported: 1, mismatched: 1 });
      expect(await listImportProblems(t.rpc, id)).toEqual([{ line: 1, code: 'type_mismatch', at: 'fields.duration_s' }]);
    }));

  it('checks every row again, whatever the importer sent', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      const id = await beginImport(t.rpc, dataset, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 });
      await sendImportBatch(t.rpc, id, {
        rows: [
          { line: 1, id: 'a', output: [{ type: 'video', path: 'a/../../b.mp4' }] },
          { line: 2, id: 'b', inputs: [{ type: 'text', text: 'x' }] },
          { line: 3, id: 'c', output: [{ type: 'text', text: 'x', path: 'y.txt' }] },
          { line: 4, id: 'd', fields: { nested: { no: true } } },
          { line: 5, id: 'e', output: [{ type: 'text', text: 'y'.repeat(20001) }] },
        ],
        problems: [],
        cursor: { bytes: 10, lines: 5, skipping: false },
      });
      expect(await listImportProblems(t.rpc, id)).toEqual([
        { line: 1, code: 'bad_path', at: 'output.0.path' },
        { line: 2, code: 'missing', at: 'inputs.0.role' },
        { line: 3, code: 'bad_value', at: 'output.0' },
        { line: 4, code: 'bad_value', at: 'fields.nested' },
        { line: 5, code: 'too_long', at: 'output.0.text' },
      ]);
      expect(await listItems(t.rpc, dataset)).toEqual([]);
    }));

  it('counts file paths that carry a variant label, which a blind study would show', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      const { counts } = await importUpload(t, dataset, manifest({ ...ITEM, output: [{ type: 'video', path: 'runs/model-a/p-0412.mp4' }] }));
      expect(counts.blind).toBe(1);
    }));

  it('lets one import run at a time, and frees a dataset whose import went silent', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      const first = await beginImport(t.rpc, dataset, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 });
      expect(await codeOf(beginImport(t.rpc, dataset, { label: 'y', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 }))).toBe('in_use');
      await t.admin();
      await t.rows(`update public.imports set updated_at = now() - interval '16 minutes' where id = $1`, [first]);
      await t.as((await t.rows<{ id: string; email: string }>(`select id, email from auth.users where email = 'editor@acme.test'`))[0] as Person);
      await beginImport(t.rpc, dataset, { label: 'y', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 });
      await t.admin();
      expect(await t.value(`select status from public.imports where id = $1`, [first])).toBe('failed');
    }));

  it('takes batches only while the import runs, with a cursor that moves forward', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      const id = await beginImport(t.rpc, dataset, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 100 });
      await sendImportBatch(t.rpc, id, { rows: [], problems: [], cursor: { bytes: 50, lines: 1, skipping: false } });
      expect(await codeOf(sendImportBatch(t.rpc, id, { rows: [], problems: [], cursor: { bytes: 40, lines: 1, skipping: false } }))).toBe('invalid');
      expect(await codeOf(sendImportBatch(t.rpc, id, { rows: [], problems: [], cursor: { bytes: 101, lines: 1, skipping: false } }))).toBe('invalid');
      await failImport(t.rpc, id);
      expect(await codeOf(sendImportBatch(t.rpc, id, { rows: [], problems: [], cursor: { bytes: 60, lines: 2, skipping: false } }))).toBe('in_use');
      expect(await codeOf(finishImport(t.rpc, id))).toBe('in_use');
    }));

  it('is for editors and up of the dataset\'s own organization', () =>
    inTx(async (t) => {
      const a = await setup(t, 'acme');
      const id = await beginImport(t.rpc, a.dataset, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 });
      await t.admin();
      const viewer = await t.memberOf(a.org, 'viewer@acme.test', 'viewer');
      const b = await setup(t, 'globex');
      for (const person of [viewer, b.editor]) {
        await t.as(person);
        expect(await codeOf(beginImport(t.rpc, a.dataset, { label: 'y', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 }))).toBe('forbidden');
        expect(await codeOf(sendImportBatch(t.rpc, id, { rows: [{ line: 1, id: 'x' }], problems: [], cursor: { bytes: 1, lines: 1, skipping: false } }))).toBe('forbidden');
        expect(await codeOf(finishImport(t.rpc, id))).toBe('forbidden');
      }
    }));
});

describe('fields', () => {
  it('are confirmed or corrected by editors, with a visibility', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importUpload(t, dataset, manifest(ITEM));
      await t.rpc.rpc('console_fields_confirm', { p_dataset: dataset, p_fields: [{ key: 'family', type: 'text', visibility: 'shown', label: 'Aile' }] });
      expect((await listFields(t.rpc, dataset)).find((f) => f.key === 'family')).toMatchObject({ type: 'text', visibility: 'shown', label: 'Aile', confirmed: true });
      expect((await t.rpc.rpc('console_fields_confirm', { p_dataset: dataset, p_fields: [{ key: 'nope', type: 'text', visibility: 'shown' }] })).error?.code).toBe('P0002');
      expect((await t.rpc.rpc('console_fields_confirm', { p_dataset: dataset, p_fields: [{ key: 'family', type: 'colour', visibility: 'shown' }] })).error?.code).toBe('23514');
      await t.admin();
      const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
      await t.as(viewer);
      expect((await t.rpc.rpc('console_fields_confirm', { p_dataset: dataset, p_fields: [] })).error?.code).toBe(DENIED);
    }));
});

describe('a connection in use', () => {
  it('keeps its place and cannot be removed while a dataset uses it', () =>
    inTx(async (t) => {
      const { org, connection } = await setup(t);
      expect(await codeOf(saveConnection(t.rpc, org, { id: connection, name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'elsewhere', roleArn: null }))).toBe('in_use');
      // Its name and role may still change.
      await saveConnection(t.rpc, org, { id: connection, name: 'Renamed', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' });
      expect(await codeOf(removeConnection(t.rpc, connection))).toBe('in_use');
    }));
});

describe('items', () => {
  it('come in pages, in id order', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importUpload(t, dataset, manifest(...['c', 'a', 'b', 'd'].map((id) => ({ id }))));
      const first = await listItems(t.rpc, dataset, { limit: 2 });
      expect(first.map((i) => i.id)).toEqual(['a', 'b']);
      expect((await listItems(t.rpc, dataset, { after: 'b', limit: 2 })).map((i) => i.id)).toEqual(['c', 'd']);
    }));
});
