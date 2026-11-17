import { describe, expect, it } from 'vitest';
import { validateSpec, type FormDefinition } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset, listImportProblems, listItems, sendImportBatch } from '../../src/datasets';
import { claimGroup, deskMediaGrant, deskMediaGrants, deskQueue } from '../../src/desk';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { previewStudy, publishStudy, saveStudy, validateStudy } from '../../src/studies';
import { inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);

type World = { org: string; editor: Person; reviewer: Person; dataset: string; own: string; renders: string; deep: string; mirror: string };

/**
 * One organization with four connections: the dataset's own (example-bucket/exports), renders (other-bucket/renders), a
 * deeper folder of the same bucket (other-bucket/renders/deep) and a mirror holding the same keys as the dataset's own
 * (mirror-bucket/exports).
 */
async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const reviewer = await t.memberOf(org, `reviewer@${slug}.test`, 'viewer');
  await t.as(editor);
  const save = (name: string, bucket: string, prefix: string) => saveConnection(t.rpc, org, { name, bucket, region: 'eu-central-1', prefix, roleArn: null });
  const own = await save('Videos', 'example-bucket', 'exports');
  const renders = await save('Renders', 'other-bucket', 'renders');
  const deep = await save('Deep renders', 'other-bucket', 'renders/deep');
  const mirror = await save('Mirror', 'mirror-bucket', 'exports');
  const dataset = await createDataset(t.rpc, org, own, 'Videos');
  return { org, editor, reviewer, dataset, own, renders, deep, mirror };
}

async function importItems(t: Tx, w: World, items: unknown[], label = 'Kasım'): Promise<string> {
  await t.as(w.editor);
  const bytes = manifest(items);
  const id = await beginImport(t.rpc, w.dataset, { label, source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  return id;
}

const one = (id: string, path: string, variant: string | null = null, extra: Record<string, unknown> = {}) => ({
  id,
  ...(variant ? { case: id.replace(/-[ab]$/, ''), variant } : {}),
  output: [{ type: 'video', path }],
  ...extra,
});

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

describe('files from several buckets in one dataset', () => {
  it('keeps each file in the connection its path names: relative to the dataset\'s, or an address the deepest folder covers', () =>
    inTx(async (t) => {
      const w = await world(t);
      const id = await importItems(t, w, [
        one('rel', 'clips/1.mp4', null, { inputs: [{ role: 'prompt', type: 'text', text: 'a cat' }, { role: 'ref', type: 'image', path: 's3://other-bucket/renders/ref.jpg' }] }),
        one('far', 's3://other-bucket/renders/2.mp4'),
        one('deeper', 's3://other-bucket/renders/deep/3.mp4'),
        one('same-bucket-own', 's3://example-bucket/exports/4.mp4'),
      ]);
      expect(await listImportProblems(t.rpc, id)).toEqual([]);
      const items = await listItems(t.rpc, w.dataset);
      const parts = Object.fromEntries(items.map((item) => [item.id, item.parts]));
      expect(parts.rel).toMatchObject([
        { slot: 'output', storageKey: 'exports/clips/1.mp4', source: w.own },
        { slot: 'input', role: 'prompt', storageKey: null, source: null, text: 'a cat' },
        { slot: 'input', role: 'ref', storageKey: 'renders/ref.jpg', source: w.renders },
      ]);
      expect(parts.far).toMatchObject([{ storageKey: 'renders/2.mp4', source: w.renders }]);
      expect(parts.deeper).toMatchObject([{ storageKey: 'renders/deep/3.mp4', source: w.deep }]);
      expect(parts['same-bucket-own']).toMatchObject([{ storageKey: 'exports/4.mp4', source: w.own }]);
    }));

  it('refuses an address no connection of the organization covers, and one only another organization\'s covers', () =>
    inTx(async (t) => {
      const w = await world(t);
      const other = await world(t, 'globex');
      await t.as(other.editor);
      await saveConnection(t.rpc, other.org, { name: 'Theirs', bucket: 'their-bucket', region: 'eu-central-1', prefix: 'secret', roleArn: null });
      const id = await importItems(t, w, [
        one('unknown-bucket', 's3://unknown-bucket/x/1.mp4'),
        one('outside-folder', 's3://other-bucket/elsewhere/2.mp4'),
        one('folder-itself', 's3://other-bucket/renders'),
        one('not-a-prefix', 's3://other-bucket/renders-old/3.mp4'),
        one('other-provider', 'gs://other-bucket/renders/4.mp4'),
        one('their-bucket', 's3://their-bucket/secret/5.mp4'),
        one('input-too', 'clips/6.mp4', null, { inputs: [{ role: 'ref', type: 'image', path: 's3://unknown-bucket/r.jpg' }] }),
        one('fine', 's3://other-bucket/renders/7.mp4'),
      ]);
      const problems = await listImportProblems(t.rpc, id);
      expect(problems.map((p) => [p.line, p.code, p.at])).toEqual([
        [1, 'no_source', 'output.0.path'],
        [2, 'no_source', 'output.0.path'],
        [3, 'no_source', 'output.0.path'],
        [4, 'no_source', 'output.0.path'],
        [5, 'no_source', 'output.0.path'],
        [6, 'no_source', 'output.0.path'],
        [7, 'no_source', 'inputs.0.path'],
      ]);
      expect((await listItems(t.rpc, w.dataset)).map((item) => item.id)).toEqual(['fine']);
    }));

  it('checks an address itself when a row comes past the parser', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const id = await beginImport(t.rpc, w.dataset, { label: 'x', source: 'upload', sourceRef: 'm.jsonl', sourceSize: 10 });
      await sendImportBatch(t.rpc, id, {
        rows: [
          { line: 1, id: 'a', output: [{ type: 'video', path: 's3://Other_Bucket/renders/1.mp4' }] },
          { line: 2, id: 'b', output: [{ type: 'video', path: 's3://other-bucket/renders/../x.mp4' }] },
          { line: 3, id: 'c', output: [{ type: 'video', path: 'ftp://other-bucket/renders/1.mp4' }] },
          { line: 4, id: 'd', output: [{ type: 'video', path: 's3://other..bucket/renders/1.mp4' }] },
          // 1,020 characters: a key alone, but not with the folder in front.
          { line: 5, id: 'e', output: [{ type: 'video', path: `clips/${'x'.repeat(1010)}.mp4` }] },
          { line: 6, id: 'f', output: [{ type: 'video', path: 's3://other-bucket/renders/6.mp4' }] },
        ],
        problems: [],
        cursor: { bytes: 10, lines: 6, skipping: false },
      });
      expect((await listImportProblems(t.rpc, id)).map((p) => [p.line, p.code])).toEqual([
        [1, 'bad_path'],
        [2, 'bad_path'],
        [3, 'bad_path'],
        [4, 'bad_path'],
        [5, 'bad_path'],
      ]);
      expect((await listItems(t.rpc, w.dataset)).map((item) => [item.id, item.parts[0]?.source])).toEqual([['f', w.renders]]);
    }));

  it('keeps a file\'s connection with its key, and a connection any file is in keeps its bucket and folder', () =>
    inTx(async (t) => {
      const w = await world(t);
      await importItems(t, w, [one('far', 's3://other-bucket/renders/2.mp4')]);
      await t.admin();
      const part = await t.value<string>(`select p.id::text from public.item_parts p join public.items i on i.id = p.item_id where i.external_id = 'far'`);
      expect(await t.errorOf(`update public.item_parts set connection_id = null where id = $1`, [part])).toBe('23514');
      expect(await t.errorOf(`update public.item_parts set storage_key = null, text_content = 'x', connection_id = $2 where id = $1`, [part, w.renders])).toBe('23514');
      await t.as(w.editor);
      // No dataset uses it, but a file is in it.
      expect(await codeOf(saveConnection(t.rpc, w.org, { id: w.renders, name: 'Renders', bucket: 'other-bucket', region: 'eu-central-1', prefix: 'renders/v2', roleArn: null }))).toBe('in_use');
      expect(await codeOf(saveConnection(t.rpc, w.org, { id: w.renders, name: 'Renders v1', bucket: 'other-bucket', region: 'eu-central-1', prefix: 'renders', roleArn: null }))).toBeNull();
      // Nothing is in this one: its folder may change.
      expect(await codeOf(saveConnection(t.rpc, w.org, { id: w.mirror, name: 'Mirror', bucket: 'mirror-bucket', region: 'eu-central-1', prefix: 'exports/v2', roleArn: null }))).toBeNull();
      await t.admin();
      const thenCommit = (statement: string) => t.errorOf(`${statement}; set constraints all immediate; set constraints all deferred`);
      expect(await thenCommit(`delete from public.connections where id = '${w.renders}'`)).toBe('23503');
    }));
});

/** A/B cases whose variant a lies in the dataset's connection and variant b in the mirror, under the same key. */
function mirrored(cases: number) {
  return Array.from({ length: cases }).flatMap((_, c) => [
    one(`m-${c}-a`, `clips/${c}.mp4`, 'model-a', { case: `case-${c}`, fields: { family: 'ugc' } }),
    one(`m-${c}-b`, `s3://mirror-bucket/exports/clips/${c}.mp4`, 'model-b', { case: `case-${c}`, fields: { family: 'ugc' } }),
  ]);
}

const AB = {
  name: 'A/B',
  dataset: 'videos',
  slice: {},
  form: { preset: 'ab_tie', show: { inputs: [], fields: [] } },
  pairing: { compare: ['model-a', 'model-b'] },
  grouping: { size: 2 },
  responses_per_task: 1,
};

async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<{ study: string; form: FormDefinition }> {
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec, form: checked.form });
  await publishStudy(t.rpc, study);
  return { study, form: checked.form };
}

describe('a task with files from two connections', () => {
  it('warns before publishing that the variants come from different connections, and not when they share one', () =>
    inTx(async (t) => {
      const w = await world(t);
      await importItems(t, w, [
        ...mirrored(2),
        // A third variant in the dataset's own connection, like model-a.
        one('m-0-c', 'clips/0c.mp4', 'model-c', { case: 'case-0' }),
        one('m-1-c', 'clips/1c.mp4', 'model-c', { case: 'case-1' }),
      ]);
      const checked = validateSpec(AB);
      if (!checked.ok) throw new Error('core refused the spec');
      const warn = async (spec: Record<string, unknown>) => {
        const answer = await validateStudy(t.rpc, w.org, spec, checked.form);
        if (!answer.ok) throw new Error(JSON.stringify(answer.problems));
        return answer.warnings.mixedSources;
      };
      expect(await warn(AB)).toEqual(['model-a', 'model-b']);
      expect(await warn({ ...AB, pairing: { compare: ['model-a', 'model-c'] } })).toEqual([]);
      expect(await warn({ ...AB, slice: { variants: ['model-a', 'model-c'] }, pairing: { compare: ['model-a', 'model-c'] } })).toEqual([]);
    }));

  it('names each file\'s connection on the desk, and signs a key two connections share only under the one asked for', () =>
    inTx(async (t) => {
      const w = await world(t);
      await importItems(t, w, mirrored(2));
      const { study } = await publish(t, w, AB);
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [task] = await deskQueue(t.rpc, study, { group });
      const parts = task?.items.map((item) => item.parts[0]) ?? [];
      expect(parts.map((part) => part?.key)).toEqual(['exports/clips/0.mp4', 'exports/clips/0.mp4']);
      expect(new Set(parts.map((part) => part?.source))).toEqual(new Set([w.own, w.mirror]));
      // The desk is told an opaque id, not where the file is.
      for (const leak of ['example-bucket', 'mirror-bucket', 'model-a', 'model-b']) expect(JSON.stringify(task), leak).not.toContain(leak);

      const taskId = task?.task as string;
      const key = 'exports/clips/0.mp4';
      expect((await deskMediaGrant(t.rpc, taskId, key))?.keys).toEqual([]);
      expect(await deskMediaGrant(t.rpc, taskId, key, w.own)).toMatchObject({ connection: { id: w.own, bucket: 'example-bucket' }, keys: [key] });
      expect(await deskMediaGrant(t.rpc, taskId, key, w.mirror)).toMatchObject({ connection: { id: w.mirror, bucket: 'mirror-bucket' }, keys: [key] });
      // A connection of the organization the task's files are not in grants nothing.
      expect((await deskMediaGrant(t.rpc, taskId, key, w.renders))?.keys).toEqual([]);
      expect((await deskMediaGrants(t.rpc, taskId, [key], w.mirror))?.connection.bucket).toBe('mirror-bucket');
    }));

  it('grants keys of one connection at a time, and a key in one connection without naming it', () =>
    inTx(async (t) => {
      const w = await world(t);
      await importItems(t, w, [
        one('s-0-a', 'clips/0.mp4', 'model-a', { case: 'case-0' }),
        one('s-0-b', 's3://other-bucket/renders/0.mp4', 'model-b', { case: 'case-0' }),
      ]);
      const { study } = await publish(t, w, AB);
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [task] = await deskQueue(t.rpc, study, { group });
      const taskId = task?.task as string;
      expect(await deskMediaGrant(t.rpc, taskId, 'renders/0.mp4')).toMatchObject({ connection: { id: w.renders }, keys: ['renders/0.mp4'] });
      expect(await deskMediaGrants(t.rpc, taskId, ['exports/clips/0.mp4', 'renders/0.mp4'])).toMatchObject({ connection: { id: w.own }, keys: ['exports/clips/0.mp4'] });
      expect(await deskMediaGrants(t.rpc, taskId, ['renders/0.mp4', 'exports/clips/0.mp4'])).toMatchObject({ connection: { id: w.renders }, keys: ['renders/0.mp4'] });
      expect(await deskMediaGrants(t.rpc, taskId, ['exports/clips/0.mp4', 'renders/0.mp4'], w.renders)).toMatchObject({ connection: { id: w.renders }, keys: ['renders/0.mp4'] });
      expect(await deskMediaGrants(t.rpc, taskId, ['exports/clips/9.mp4', 'renders/0.mp4'])).toMatchObject({ connection: { id: w.renders }, keys: ['renders/0.mp4'] });
      // A key the desk does not show, after a granted one, does not change the connection the granted one is signed with.
      expect(await deskMediaGrants(t.rpc, taskId, ['renders/0.mp4', 'exports/clips/9.mp4'])).toMatchObject({ connection: { id: w.renders }, keys: ['renders/0.mp4'] });
    }));

  it('shows the console\'s preview with each file\'s connection', () =>
    inTx(async (t) => {
      const w = await world(t);
      await importItems(t, w, mirrored(1));
      const checked = validateSpec(AB);
      if (!checked.ok) throw new Error('core refused the spec');
      await t.as(w.reviewer);
      const preview = await previewStudy(t.rpc, w.org, AB, checked.form, 1);
      if (!preview.ok) throw new Error('no preview');
      expect(new Set(preview.tasks[0]?.items.map((item) => item.parts[0]?.source))).toEqual(new Set([w.own, w.mirror]));
    }));
});
