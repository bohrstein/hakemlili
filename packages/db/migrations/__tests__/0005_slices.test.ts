import { describe, expect, it } from 'vitest';
import { parseSliceDefinition, selectSlice, type SliceDefinition, type SliceItem } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { freezeSlice, listFieldValues, listSliceItems, listSlices, listVariants, previewSlice, removeSlice, saveSlice } from '../../src/slices';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);

/** A deterministic mix of items: cases with two variants, some without a case or a variant, and every kind of field. */
function items(count: number, offset = 0) {
  const families = ['ugc', 'cinematic', 'product', 'İç mekân'];
  return Array.from({ length: count }, (_, n) => {
    const i = n + offset;
    const fields: Record<string, unknown> = { family: families[i % 4], duration_s: (i % 9) + 1, reviewed: i % 3 === 0, tags: i % 5 === 0 ? ['el', 'yüz'] : i % 5 === 1 ? ['ses'] : [] };
    if (i % 7 === 0) delete fields.family;
    if (i % 11 === 0) fields.family = null;
    return {
      id: `p-${String(i).padStart(4, '0')}${i % 13 === 0 ? 'ç' : ''}`,
      ...(i % 10 === 9 ? {} : { case: `c-${Math.floor(i / 2)}` }),
      ...(i % 17 === 0 ? {} : { variant: i % 2 ? 'model-b' : 'model-a' }),
      fields,
    };
  });
}

type Setup = { org: string; editor: Person; dataset: string };

async function setup(t: Tx, slug = 'acme'): Promise<Setup> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Videos');
  return { org, editor, dataset };
}

async function importItems(t: Tx, dataset: string, list: unknown[], label: string) {
  const bytes = manifest(list);
  const id = await beginImport(t.rpc, dataset, { label, source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

describe('slices', () => {
  it('show a member of another organization nothing, and a visitor not even the tables', () =>
    inTx(async (t) => {
      const a = await setup(t, 'acme');
      await importItems(t, a.dataset, items(20), 'Kasım');
      const slice = await saveSlice(t.rpc, a.dataset, { name: 'Hepsi', definition: {} });
      await freezeSlice(t.rpc, slice);
      const b = await setup(t, 'globex');
      await t.as(b.editor);
      expect(await t.count('public.slices', 'org_id = $1', [a.org])).toBe(0);
      expect(await t.count('public.slice_items', 'org_id = $1', [a.org])).toBe(0);
      expect(await listSlices(t.rpc, a.dataset)).toEqual([]);
      expect(await listSliceItems(t.rpc, slice)).toEqual([]);
      expect(await listFieldValues(t.rpc, a.dataset, 'family')).toEqual([]);
      expect(await codeOf(previewSlice(t.rpc, a.dataset, {}))).toBe('forbidden');
      expect(await codeOf(saveSlice(t.rpc, a.dataset, { name: 'x', definition: {} }))).toBe('forbidden');
      expect(await codeOf(freezeSlice(t.rpc, slice))).toBe('forbidden');
      expect(await codeOf(removeSlice(t.rpc, slice))).toBe('forbidden');
      await t.anon();
      expect(await t.errorOf(`select * from public.slices`)).toBe(DENIED);
      expect(await t.errorOf(`select * from public.slice_items`)).toBe(DENIED);
    }));

  it('are made, frozen and removed by editors; a viewer may only look', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importItems(t, dataset, items(10), 'Kasım');
      const draft = await saveSlice(t.rpc, dataset, { name: 'Taslak', definition: { variants: ['model-a'] } });
      await t.admin();
      const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
      await t.as(viewer);
      expect((await listSlices(t.rpc, dataset)).map((s) => s.name)).toEqual(['Taslak']);
      expect((await previewSlice(t.rpc, dataset, { variants: ['model-a'] })).count).toBeGreaterThan(0);
      expect(await codeOf(saveSlice(t.rpc, dataset, { name: 'x', definition: {} }))).toBe('forbidden');
      expect(await codeOf(freezeSlice(t.rpc, draft))).toBe('forbidden');
      expect(await codeOf(removeSlice(t.rpc, draft))).toBe('forbidden');
      expect(await t.errorOf(`insert into public.slices (org_id, dataset_id, name) values ($1, $2, 'x')`, [org, dataset])).toBe(DENIED);
    }));

  it('freeze their selection into a list that later imports do not change', () =>
    inTx(async (t) => {
      const { dataset, editor } = await setup(t);
      await importItems(t, dataset, items(30), 'Kasım');
      const definition: SliceDefinition = { where: { family: 'ugc' } };
      const preview = await previewSlice(t.rpc, dataset, definition);
      const slice = await saveSlice(t.rpc, dataset, { name: 'UGC', definition });
      const count = await freezeSlice(t.rpc, slice);
      const before = await listSliceItems(t.rpc, slice, { limit: 200 });
      expect(before).toHaveLength(count);
      expect(count).toBe(preview.count);
      expect(before.map((i) => i.position)).toEqual(Array.from({ length: count }, (_, i) => i + 1));
      // The list keeps the selection's order.
      expect(before.slice(0, 10).map((i) => i.id)).toEqual(preview.first);

      // More items that the definition would select arrive.
      await importItems(t, dataset, items(30, 100), 'Aralık');
      await t.as(editor);
      expect((await previewSlice(t.rpc, dataset, definition)).count).toBeGreaterThan(count);
      expect(await listSliceItems(t.rpc, slice, { limit: 200 })).toEqual(before);
      expect((await listSlices(t.rpc, dataset)).find((s) => s.id === slice)).toMatchObject({ itemCount: count, definition });
    }));

  it('keep a frozen slice as it is, refuse an empty one, and a name used twice', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importItems(t, dataset, items(10), 'Kasım');
      const slice = await saveSlice(t.rpc, dataset, { name: 'Hepsi', definition: {} });
      await freezeSlice(t.rpc, slice);
      expect(await codeOf(saveSlice(t.rpc, dataset, { id: slice, name: 'Değişti', definition: {} }))).toBe('in_use');
      expect(await codeOf(freezeSlice(t.rpc, slice))).toBe('in_use');
      expect(await codeOf(saveSlice(t.rpc, dataset, { name: 'Hepsi', definition: {} }))).toBe('conflict');
      const empty = await saveSlice(t.rpc, dataset, { name: 'Boş', definition: { variants: ['model-z'] } });
      expect(await codeOf(freezeSlice(t.rpc, empty))).toBe('invalid');
      expect((await listSlices(t.rpc, dataset)).find((s) => s.id === empty)?.frozenAt).toBeNull();
      await removeSlice(t.rpc, slice);
      expect((await listSlices(t.rpc, dataset)).map((s) => s.name)).toEqual(['Boş']);
    }));

  it('keep their items: one item cannot be deleted from under a frozen slice, but a whole dataset or organization can go', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importItems(t, dataset, items(10), 'Kasım');
      const slice = await saveSlice(t.rpc, dataset, { name: 'Hepsi', definition: {} });
      await freezeSlice(t.rpc, slice);
      await t.admin();
      // The check waits for the commit, which a test never reaches: `set constraints all immediate` runs it now, and the
      // last statement puts it back. The ids are ours, so they go into the text (several statements take no parameters).
      const thenCommit = (statement: string) => t.errorOf(`${statement}; set constraints all immediate; set constraints all deferred`);
      const item = await t.value<string>('select item_id from public.slice_items where slice_id = $1 limit 1', [slice]);
      expect(await thenCommit(`delete from public.items where id = '${item}'`)).toBe('23503');
      expect(await t.count('public.items', 'id = $1', [item])).toBe(1);

      const other = await setup(t, 'beta');
      await importItems(t, other.dataset, items(10), 'Kasım');
      await freezeSlice(t.rpc, await saveSlice(t.rpc, other.dataset, { name: 'Hepsi', definition: {} }));
      await t.admin();
      expect(await thenCommit(`delete from public.datasets where id = '${dataset}'`)).toBeNull();
      expect(await t.count('public.slices', 'id = $1', [slice])).toBe(0);
      expect(await thenCommit(`delete from public.organizations where id = '${other.org}'`)).toBeNull();
      expect(await t.count('public.slice_items', 'org_id = any($1)', [[org, other.org]])).toBe(0);
    }));

  it('tell how many listed ids do not exist', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importItems(t, dataset, items(5), 'Kasım');
      expect(await previewSlice(t.rpc, dataset, { ids: ['p-0001', 'p-0002', 'nope'] })).toEqual({ count: 2, first: ['p-0001', 'p-0002'], missing: 1 });
    }));

  it('offer each field\'s values and the variants, most common first', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importItems(t, dataset, items(20), 'Kasım');
      const tags = await listFieldValues(t.rpc, dataset, 'tags');
      expect(tags.map((v) => v.value)).toEqual(['el', 'ses', 'yüz']);
      expect(tags.find((v) => v.value === 'el')?.items).toBe(4);
      expect((await listFieldValues(t.rpc, dataset, 'reviewed')).map((v) => v.value).sort()).toEqual([false, true]);
      expect((await listVariants(t.rpc, dataset)).map((v) => v.variant)).toEqual(['model-a', 'model-b']);
    }));
});

describe('slice definitions', () => {
  it('are accepted and refused by the database exactly as core accepts and refuses them', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      const cases: unknown[] = [
        {},
        { where: { family: 'ugc', duration_s: [1, 2], reviewed: true, note: null } },
        { where: { family: [] } },
        { where: { family: { nested: 1 } } },
        { where: { 'bad key': 1 } },
        { where: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, 1])) },
        { where: { family: ['a', 'a'] } },
        { imports: ['Kasım'] },
        { imports: [] },
        { imports: ['x'.repeat(81)] },
        { variants: ['model-a', 'model-a'] },
        { ids: ['p-1'] },
        { ids: [''] },
        { sample: { size: 10, seed: 'nov-1', perVariant: true } },
        { sample: { size: 0, seed: 'x' } },
        { sample: { size: 1.5, seed: 'x' } },
        { sample: { size: 10 } },
        { sample: { size: 10, seed: 'x', extra: 1 } },
        { sample: { size: 10, seed: 'x', perVariant: 'yes' } },
        { colour: 'red' },
      ];
      for (const definition of cases) {
        const core = parseSliceDefinition(definition).ok;
        const sql = (await codeOf(previewSlice(t.rpc, dataset, definition as SliceDefinition))) === null;
        expect(sql, JSON.stringify(definition)).toBe(core);
      }
    }));
});

describe('the database\'s selection', () => {
  it('orders ids by their bytes whatever collation the database or the column has', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importItems(t, dataset, ['a-1', 'B-1', 'b-2', 'Ç-1', 'c-3', '_x', 'Z'].map((id) => ({ id, case: 'one' })), 'Kasım');
      await t.admin();
      // A hosted database is not in the C locale: make the column sort the English way, as en_US would.
      await t.rows(`alter table public.items alter column external_id type text collate "en-x-icu"`);
      const naive = await t.rows<{ external_id: string }>(`select external_id from public.items where dataset_id = $1 order by external_id`, [dataset]);
      expect(naive.map((r) => r.external_id)).not.toEqual(['B-1', 'Z', '_x', 'a-1', 'b-2', 'c-3', 'Ç-1']);
      const reference: SliceItem[] = naive.map((r) => ({ id: r.external_id, case: 'one', variant: null, importLabel: 'Kasım', fields: {} }));
      for (const definition of [{}, { sample: { size: 7, seed: 's' } }] as SliceDefinition[]) {
        const sql = await t.rows<{ external_id: string }>(`select external_id from private.slice_select($1, $2) order by slice_position`, [dataset, JSON.stringify(definition)]);
        expect(sql.map((r) => r.external_id)).toEqual(selectSlice(reference, definition));
      }
      expect(selectSlice(reference, {})).toEqual(['B-1', 'Z', '_x', 'a-1', 'b-2', 'c-3', 'Ç-1']);
    }));

  it('picks the same items in the same order as the TypeScript reference, for every kind of definition and seed', () =>
    inTx(async (t) => {
      const { dataset } = await setup(t);
      await importItems(t, dataset, items(240), 'Kasım');
      await importItems(t, dataset, items(120, 300), 'Aralık');
      await t.admin();
      const rows = await t.rows<{ id: string; case_key: string | null; variant: string | null; label: string | null; fields: Record<string, unknown> }>(
        `select i.external_id as id, i.case_key, i.variant, m.label, i.fields from public.items i left join public.imports m on m.id = i.import_id where i.dataset_id = $1`,
        [dataset],
      );
      const reference: SliceItem[] = rows.map((r) => ({ id: r.id, case: r.case_key, variant: r.variant, importLabel: r.label, fields: r.fields }));
      const definitions: SliceDefinition[] = [
        {},
        { where: { family: 'ugc' } },
        { where: { family: ['ugc', 'İç mekân'], reviewed: false } },
        { where: { family: null } },
        { where: { tags: ['yüz', 'ses'] } },
        { where: { duration_s: [3, 4, 5] }, variants: ['model-b'] },
        { where: { duration_s: '3' } },
        { imports: ['Aralık'] },
        { variants: ['model-a'], imports: ['Kasım'] },
        { ids: ['p-0013ç', 'p-0002', 'p-0301', 'nope'] },
        { sample: { size: 25, seed: 'nov-1' } },
        { sample: { size: 25, seed: 'dec-7' } },
        { sample: { size: 30, seed: 'nov-1', perVariant: true } },
        { sample: { size: 10, seed: 'ş:ğ', perVariant: true }, where: { reviewed: true } },
        { sample: { size: 1000, seed: 'all' }, imports: ['Kasım'] },
      ];
      for (const definition of definitions) {
        const sql = await t.rows<{ external_id: string }>(`select external_id from private.slice_select($1, $2) order by slice_position`, [dataset, JSON.stringify(definition)]);
        expect(sql.map((r) => r.external_id), JSON.stringify(definition)).toEqual(selectSlice(reference, definition));
      }
      // Not by accident: the definitions did select things, and different seeds gave different samples.
      expect(selectSlice(reference, { sample: { size: 25, seed: 'nov-1' } })).not.toEqual(selectSlice(reference, { sample: { size: 25, seed: 'dec-7' } }));
      expect(selectSlice(reference, { where: { family: 'ugc' } }).length).toBeGreaterThan(20);
    }), 60_000);
});
