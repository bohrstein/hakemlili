import { describe, expect, it } from 'vitest';
import { finishImport, listItems, removeImport, sendImportBatch, type Item } from '../../src/datasets';
import { DbError } from '../../src/rpc';
import { inTx, type Person, type Tx } from '../../test/helpers';

type World = { org: string; owner: Person; editor: Person; viewer: Person; dataset: string };

async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const owner = await t.memberOf(org, `owner@${slug}.test`, 'owner');
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const viewer = await t.memberOf(org, `viewer@${slug}.test`, 'viewer');
  await t.as(editor);
  const connection = await t.value<string>(
    `insert into public.connections (org_id, name, bucket, region, prefix, created_by) values ($1, 'Videos', 'bucket', 'eu-central-1', 'prefix', $2) returning id`,
    [org, editor.id],
  );
  const dataset = await t.value<string>(
    `insert into public.datasets (org_id, connection_id, name, slug, created_by) values ($1, $2, 'Set', 'set', $3) returning id`,
    [org, connection, editor.id],
  );
  return { org, owner, editor, viewer, dataset };
}

async function runImport(t: Tx, w: World, rows: readonly { id: string; variant?: string | null }[]): Promise<string> {
  const importId = await t.value<string>(
    `insert into public.imports (org_id, dataset_id, label, source, source_ref, source_size, status, started_at, started_by)
     values ($1, $2, 'test', 'upload', 'inline', 0, 'running', now(), $3) returning id`,
    [w.org, w.dataset, w.editor.id],
  );
  await sendImportBatch(t.rpc, importId, {
    rows: rows.map((row, index) => ({ line: index + 1, id: row.id, variant: row.variant ?? null, fields: {}, parts: [] })),
    problems: [],
    cursor: { bytes: 10, lines: rows.length, skipping: false },
  });
  await finishImport(t.rpc, importId);
  return importId;
}

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof DbError ? error.code : String(error)),
  );

describe('import remove (0028)', () => {
  it('deletes an import and its items for an editor', () =>
    inTx(async (t) => {
      const w = await world(t);
      const importId = await runImport(t, w, [{ id: 'a-1' }, { id: 'a-2' }]);
      await removeImport(t.rpc, importId);
      expect(await t.count('public.items', 'dataset_id = $1', [w.dataset])).toBe(0);
      expect(await t.count('public.imports', 'id = $1', [importId])).toBe(0);
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'import.removed' and target = $1`, [importId])).toBe(1);
    }));

  it('refuses a viewer', () =>
    inTx(async (t) => {
      const w = await world(t);
      const importId = await runImport(t, w, [{ id: 'b-1' }]);
      await t.as(w.viewer);
      expect(await code(removeImport(t.rpc, importId))).toBe('forbidden');
    }));

  it('refuses a bogus import id', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      expect(await code(removeImport(t.rpc, '00000000-0000-4000-8000-000000000000'))).toBe('not_found');
    }));

  it('refuses when an item is in a frozen slice', () =>
    inTx(async (t) => {
      const w = await world(t);
      const importId = await runImport(t, w, [{ id: 'c-1' }, { id: 'c-2' }]);
      // Make a slice, freeze it, which links items to it via slice_items.
      await t.rows(
        `insert into public.slices (org_id, dataset_id, name, definition, item_count, frozen_at, frozen_by, created_by)
         values ($1, $2, 's', '{}'::jsonb, 2, now(), $3, $3) returning id`,
        [w.org, w.dataset, w.editor.id],
      );
      const sliceId = await t.value<string>(`select id from public.slices where dataset_id = $1 limit 1`, [w.dataset]);
      await t.rows(
        `insert into public.slice_items (slice_id, item_id, position)
         select $1, id, row_number() over (order by external_id) from public.items where import_id = $2`,
        [sliceId, importId],
      );
      await t.as(w.editor);
      expect(await code(removeImport(t.rpc, importId))).toBe('in_use');
      expect(await t.count('public.items', 'import_id = $1', [importId])).toBe(2);
    }));

  it("another organization's editor cannot see or remove it", () =>
    inTx(async (t) => {
      const w = await world(t);
      const importId = await runImport(t, w, [{ id: 'd-1' }]);
      const other = await world(t, 'other');
      await t.as(other.editor);
      expect(await code(removeImport(t.rpc, importId))).toBe('not_found');
    }));

  it("console_items accepts an import filter and includes each item's importId", () =>
    inTx(async (t) => {
      const w = await world(t);
      const firstImport = await runImport(t, w, [{ id: 'e-1' }, { id: 'e-2' }]);
      const secondImport = await runImport(t, w, [{ id: 'f-1' }]);
      await t.as(w.editor);
      const scoped = (await listItems(t.rpc, w.dataset, { importId: firstImport })) as Item[];
      expect(scoped.map((i) => i.id).sort()).toEqual(['e-1', 'e-2']);
      expect(scoped.every((i) => i.importId === firstImport)).toBe(true);
      const all = (await listItems(t.rpc, w.dataset, { limit: 50 })) as Item[];
      expect(all.map((i) => i.id).sort()).toEqual(['e-1', 'e-2', 'f-1']);
      const secondScoped = (await listItems(t.rpc, w.dataset, { importId: secondImport })) as Item[];
      expect(secondScoped.map((i) => i.id)).toEqual(['f-1']);
    }));
});
