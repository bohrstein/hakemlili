import { describe, expect, it, vi } from 'vitest';
import { USAGE, UsageError, parseArgs, run, type Context } from '../commands';
import type { ApiClient } from '../http';

const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const DATASET = 'd0000000-0000-4000-8000-000000000001';
const CONNECTION = 'c0000000-0000-4000-8000-000000000001';
const STUDY = 'a0000000-0000-4000-8000-0000000000aa';
const IMPORT = 'e0000000-0000-4000-8000-000000000001';
const IDENTITY = { org: ORG, slug: 'acme', role: 'editor' as const, name: 'CI', dailyLimit: 1000, usedToday: 1, functions: [] };

class Refusal {
  constructor(readonly state: string) {}
}
type Handler = (args: Record<string, unknown>) => unknown;

function fakeApi(handlers: Record<string, Handler> = {}) {
  const calls: [string, Record<string, unknown>][] = [];
  const client: ApiClient = {
    rpc: async (fn, args = {}) => {
      calls.push([fn, args]);
      const handler = handlers[fn];
      if (!handler) return { data: null, error: { code: '42501' } };
      const out = handler(args);
      return out instanceof Refusal ? { data: null, error: { code: out.state } } : { data: out ?? null, error: null };
    },
    whoami: vi.fn(async () => IDENTITY),
  };
  return { client, calls, fns: () => calls.map(([fn]) => fn) };
}

function contextOf(client: ApiClient | null, files: Record<string, string> = {}) {
  const written: Record<string, { content: string; mode: number | undefined }> = {};
  const progress: string[] = [];
  const context: Context = {
    client,
    readFile: async (path) => {
      if (!(path in files)) throw new Error('ENOENT');
      return new TextEncoder().encode(files[path]);
    },
    exists: async (path) => path in files || path in written,
    writeNew: async (path, content, options) => {
      written[path] = { content, mode: options?.mode };
    },
    progress: (line) => progress.push(line),
  };
  return { context, written, progress };
}

const usage = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof UsageError ? error.code : `not a usage error: ${String(error)}`));

describe('parseArgs', () => {
  it('splits flags and their values from the rest, in order', () => {
    expect(parseArgs(['create', '--name', 'Shots', '--connection', CONNECTION, 'extra'])).toEqual({ positional: ['create', 'extra'], flags: { name: 'Shots', connection: CONNECTION } });
    expect(parseArgs([])).toEqual({ positional: [], flags: {} });
  });

  it('refuses a flag without its value', () => {
    expect(() => parseArgs(['--name'])).toThrow(UsageError);
    expect(() => parseArgs(['--name', '--connection', 'x'])).toThrow(UsageError);
  });
});

describe('run', () => {
  it('prints the usage for help or nothing, and refuses an unknown command or option', async () => {
    for (const argv of [[], ['help'], ['--help']]) expect((await run(argv, contextOf(null).context)).value).toEqual({ usage: USAGE });
    expect(await usage(run(['frobnicate'], contextOf(null).context))).toBe('usage');
    expect(await usage(run(['datasets', '--all', 'yes'], contextOf(fakeApi().client).context))).toBe('usage');
  });

  it('says a key is needed before calling anything without one', async () => {
    for (const argv of [['whoami'], ['datasets'], ['study', STUDY], ['results', STUDY]]) expect(await usage(run(argv, contextOf(null).context))).toBe('no_key');
  });

  it('lists in the key\'s organization', async () => {
    const api = fakeApi({ console_connections: () => [], console_datasets: () => [], console_studies: () => [] });
    for (const command of ['connections', 'datasets', 'studies']) expect((await run([command], contextOf(api.client).context)).value).toEqual([]);
    expect(api.calls).toEqual([
      ['console_connections', { p_org: ORG }],
      ['console_datasets', { p_org: ORG }],
      ['console_studies', { p_org: ORG }],
    ]);
    expect((await run(['whoami'], contextOf(api.client).context)).value).toEqual(IDENTITY);
  });

  it('makes a dataset on a connection, by name', async () => {
    const api = fakeApi({ console_dataset_create: () => DATASET });
    expect((await run(['dataset', 'create', '--connection', CONNECTION.toUpperCase(), '--name', 'Shots'], contextOf(api.client).context)).value).toEqual({ id: DATASET });
    expect(api.calls).toEqual([['console_dataset_create', { p_org: ORG, p_connection: CONNECTION, p_name: 'Shots' }]]);
    expect(await usage(run(['dataset', 'create', '--connection', CONNECTION], contextOf(api.client).context))).toBe('usage');
    expect(await usage(run(['dataset', 'create', '--connection', 'shots', '--name', 'x'], contextOf(api.client).context))).toBe('usage');
  });

  it('shows a dataset with its fields, variants and imports, or not found', async () => {
    const row = { id: DATASET, org_id: ORG, connection_id: CONNECTION, connection_name: 'Shots', connection_prefix: 'exports', slug: 'shots', name: 'Shots', item_count: 12, created_at: '2026-11-16T10:00:00Z' };
    const api = fakeApi({ console_dataset: () => [row], console_fields: () => [], console_dataset_variants: () => [{ variant: 'model-a', items: 6 }], console_imports: () => [] });
    expect((await run(['dataset', DATASET], contextOf(api.client).context)).value).toMatchObject({ id: DATASET, name: 'Shots', itemCount: 12, fields: [], variants: [{ variant: 'model-a', items: 6 }], imports: [] });
    const none = fakeApi({ console_dataset: () => [] });
    await expect(run(['dataset', DATASET], contextOf(none.client).context)).rejects.toMatchObject({ code: 'not_found' });
    expect(await usage(run(['dataset', 'shots'], contextOf(api.client).context))).toBe('usage');
  });

  it('confirms fields from a file it checks first', async () => {
    const api = fakeApi({ console_fields_confirm: () => null, console_fields: () => [] });
    const fields = [{ key: 'family', type: 'category', visibility: 'shown', label: 'Family' }, { key: 'seed', type: 'number', visibility: 'hidden' }];
    const { context } = contextOf(api.client, { 'fields.json': JSON.stringify(fields), 'bad.json': JSON.stringify([{ key: 'x', type: 'colour', visibility: 'shown' }]), 'notjson.json': 'key,type' });
    await run(['fields', 'confirm', DATASET, 'fields.json'], context);
    expect(api.calls[0]).toEqual(['console_fields_confirm', { p_dataset: DATASET, p_fields: [fields[0], { ...fields[1], label: null }] }]);
    expect(await usage(run(['fields', 'confirm', DATASET, 'bad.json'], context))).toBe('invalid');
    expect(await usage(run(['fields', 'confirm', DATASET, 'notjson.json'], context))).toBe('json');
    expect(await usage(run(['fields', 'confirm', DATASET, 'missing.json'], context))).toBe('unreadable');
    expect(await usage(run(['fields', DATASET], context))).toBe('usage');
    expect(api.fns().filter((fn) => fn === 'console_fields_confirm')).toHaveLength(1);
  });

  describe('import', () => {
    const counts = { lines: 0, imported: 0, updated: 0, rejected: 0, mismatched: 0, blind: 0 };

    /** The database's side of an import: it keeps the cursor and counts what each batch brings. */
    function importer({ failAt }: { failAt?: number } = {}) {
      let cursor = { bytes: 0, lines: 0, skipping: false };
      let size = 0;
      const total = { ...counts };
      let batches = 0;
      return fakeApi({
        console_import_begin: (args) => {
          size = args.p_source_size as number;
          return IMPORT;
        },
        console_import: () => [{ id: IMPORT, org_id: ORG, dataset_id: DATASET, label: 'x', source: 'upload', source_ref: 'x', source_size: size, status: 'running', cursor, counts: total, started_at: '2026-11-16T10:00:00Z', finished_at: null }],
        console_import_items: (args) => {
          batches += 1;
          if (failAt === batches) return new Refusal('XX000');
          cursor = args.p_cursor as typeof cursor;
          total.lines += (args.p_rows as unknown[]).length + (args.p_problems as unknown[]).length;
          total.imported += (args.p_rows as unknown[]).length;
          total.rejected += (args.p_problems as unknown[]).length;
          return total;
        },
        console_import_finish: () => total,
        console_import_problems: () => [{ line: 3, code: 'unknown_key', at: 'nope' }],
        console_import_fail: () => null,
      });
    }

    const good = `${JSON.stringify({ id: 'a', output: [{ type: 'text', text: 'one' }] })}\n${JSON.stringify({ id: 'b', output: [{ type: 'text', text: 'two' }] })}\n`;

    it('opens an upload import named after the file, runs it to its end and gives the counts', async () => {
      const api = importer();
      const { context, progress } = contextOf(api.client, { 'runs/shots.jsonl': good });
      const outcome = await run(['import', DATASET, 'runs/shots.jsonl'], context);
      expect(outcome).toEqual({ value: { import: IMPORT, counts: { ...counts, lines: 2, imported: 2 }, problems: [] }, failed: false });
      expect(api.calls[0]).toEqual(['console_import_begin', { p_dataset: DATASET, p_label: 'shots.jsonl', p_source: 'upload', p_source_ref: 'shots.jsonl', p_source_size: new TextEncoder().encode(good).length }]);
      expect(api.fns()).not.toContain('console_import_problems');
      expect(progress).toEqual(['2 lines read, 2 items written']);
    });

    it('takes a label, and reports refused lines with a failing outcome', async () => {
      const api = importer();
      const { context } = contextOf(api.client, { 'm.jsonl': `${good}{"id":"c","nope":1}\n` });
      const outcome = await run(['import', DATASET, 'm.jsonl', '--label', '  November run  '], context);
      expect(api.calls[0]?.[1]).toMatchObject({ p_label: 'November run' });
      expect(outcome.failed).toBe(true);
      expect(outcome.value).toMatchObject({ counts: { rejected: 1, imported: 2 }, problems: [{ line: 3, code: 'unknown_key', at: 'nope' }] });
    });

    it('closes the import when a step fails, and passes the failure on', async () => {
      const api = importer({ failAt: 1 });
      const { context } = contextOf(api.client, { 'm.jsonl': good });
      await expect(run(['import', DATASET, 'm.jsonl'], context)).rejects.toMatchObject({ code: 'unavailable' });
      expect(api.calls.at(-1)).toEqual(['console_import_fail', { p_import: IMPORT }]);
    });

    it('needs a dataset id and a readable file', async () => {
      const { context } = contextOf(importer().client);
      expect(await usage(run(['import', 'shots', 'm.jsonl'], context))).toBe('usage');
      expect(await usage(run(['import', DATASET], context))).toBe('usage');
      expect(await usage(run(['import', DATASET, 'missing.jsonl'], context))).toBe('unreadable');
    });
  });

  describe('study', () => {
    const spec = { name: 'Which is better', dataset: 'shots', slice: {}, form: { preset: 'ab' }, pairing: { compare: ['model-a', 'model-b'] } };
    const validation = { ok: true, items: 12, tasks: 6, groups: null, report: { no_case: 0, other_variant: 0, missing_partner: 0, ambiguous: 0, no_reference: 0 }, warnings: { hidden_fields: [], unknown_fields: [], blind_paths: 2, mixed_sources: [] } };
    const files = { 'spec.json': JSON.stringify(spec), 'bad.json': JSON.stringify({ name: 'x', form: { preset: 'nope' } }) };

    it('checks a spec here first, every problem at once, and asks the database nothing when it fails', async () => {
      const api = fakeApi();
      for (const action of ['validate', 'save']) {
        const outcome = await run(['study', action, 'bad.json'], contextOf(api.client, files).context);
        expect(outcome.failed).toBe(true);
        expect(outcome.value).toEqual({ ok: false, problems: expect.arrayContaining([{ code: 'bad_value', at: 'form.preset' }, { code: 'missing', at: 'dataset' }]) });
      }
      expect(api.calls).toEqual([]);
    });

    it('validates on the database with the form core resolved, and saves a new or a named draft', async () => {
      const api = fakeApi({ console_study_validate: () => validation, console_study_save: () => STUDY });
      const { context } = contextOf(api.client, files);
      const checked = await run(['study', 'validate', 'spec.json'], context);
      expect(checked.failed).toBe(false);
      expect(checked.value).toMatchObject({ ok: true, tasks: 6, warnings: { blindPaths: 2 } });
      const [, args] = api.calls[0] ?? [];
      expect(args).toMatchObject({ p_org: ORG, p_spec: spec, p_form: { preset: 'ab', layout: 'pair' } });

      expect((await run(['study', 'save', 'spec.json'], context)).value).toEqual({ id: STUDY });
      expect(api.calls[1]?.[1]).toMatchObject({ p_org: ORG, p_id: null, p_spec: spec });
      await run(['study', 'save', 'spec.json', '--id', STUDY], context);
      expect(api.calls[2]?.[1]).toMatchObject({ p_id: STUDY });
      expect(await usage(run(['study', 'validate', 'spec.json', '--id', STUDY], context))).toBe('usage');
    });

    it('fails a dry run the database refuses', async () => {
      const api = fakeApi({ console_study_validate: () => ({ ok: false, problems: [{ code: 'not_found', at: 'dataset' }] }) });
      const outcome = await run(['study', 'validate', 'spec.json'], contextOf(api.client, files).context);
      expect(outcome).toEqual({ value: { ok: false, problems: [{ code: 'not_found', at: 'dataset' }] }, failed: true });
    });

    it('publishes, moves the status, and shows a study', async () => {
      const record = { id: STUDY, org_id: ORG, slug: 's', name: 'S', status: 'published', dataset: { id: DATASET, slug: 'shots', name: 'Shots' }, slice: null, form: {}, spec: {}, task_count: 6, group_count: null, created_at: 'x', published_at: 'x', closed_at: null };
      const api = fakeApi({ console_study_publish: () => ({ tasks: 6, groups: null }), console_study_set_status: () => null, console_study: () => record });
      const { context } = contextOf(api.client);
      expect((await run(['study', 'publish', STUDY], context)).value).toEqual({ id: STUDY, tasks: 6, groups: null });
      expect((await run(['study', 'status', STUDY, 'paused'], context)).value).toEqual({ id: STUDY, status: 'paused' });
      expect(api.calls[1]).toEqual(['console_study_set_status', { p_id: STUDY, p_status: 'paused' }]);
      for (const status of ['draft', 'archived', undefined]) expect(await usage(run(['study', 'status', STUDY, ...(status ? [status] : [])], context))).toBe('usage');
      expect((await run(['study', STUDY], context)).value).toMatchObject({ id: STUDY, taskCount: 6 });
      await expect(run(['study', STUDY], contextOf(fakeApi({ console_study: () => null }).client).context)).rejects.toMatchObject({ code: 'not_found' });
    });
  });

  it('reads results with a breakdown, and nothing by reviewer', async () => {
    const api = fakeApi({ console_study: () => null });
    await expect(run(['results', STUDY, '--by', 'variant'], contextOf(api.client).context)).rejects.toMatchObject({ code: 'not_found' });
    await expect(run(['results', STUDY, '--by', 'reviewer'], contextOf(api.client).context)).rejects.toThrow(/reviewer/);
    expect(await usage(run(['results', STUDY, '--filter', 'x'], contextOf(api.client).context))).toBe('usage');
  });

  describe('blind', () => {
    const manifest = `${JSON.stringify({ id: 'p1-a', case: 'p1', variant: 'model-a', output: [{ type: 'video', path: 'runs/model-a/p1.mp4' }] })}\n`;

    it('needs no key, and writes the manifest, the script and a private map', async () => {
      const { context, written } = contextOf(null, { 'm.jsonl': manifest });
      const outcome = await run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 's3://media/exports/', '--out', 'plan/'], context);
      expect(outcome.failed).toBe(false);
      expect(outcome.value).toMatchObject({ items: 1, copies: 1, problems: [], files: { manifest: 'plan/manifest.blind.jsonl', script: 'plan/copy-blind.sh', map: 'plan/blind-map.json' } });
      expect(Object.keys(written)).toEqual(['plan/manifest.blind.jsonl', 'plan/copy-blind.sh', 'plan/blind-map.json']);
      expect(written['plan/copy-blind.sh']?.mode).toBe(0o755);
      expect(written['plan/blind-map.json']?.mode).toBe(0o600);
      expect(written['plan/manifest.blind.jsonl']?.content).toMatch(/s3:\/\/media\/blind\/[0-9a-f]{32}\.mp4/);
      expect(JSON.parse(written['plan/blind-map.json']?.content ?? '')).toMatchObject({ salt: expect.stringMatching(/^[0-9a-f]{64}$/), files: [{ variant: 'model-a' }] });
    });

    it('reuses a map\'s salt, so the names come out the same', async () => {
      const first = contextOf(null, { 'm.jsonl': manifest });
      await run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 's3://media/exports/', '--out', 'a'], first.context);
      const map = first.written['a/blind-map.json']?.content ?? '';
      const second = contextOf(null, { 'm.jsonl': manifest, 'map.json': map });
      await run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 's3://media/exports/', '--out', 'b', '--map', 'map.json'], second.context);
      expect(second.written['b/manifest.blind.jsonl']?.content).toBe(first.written['a/manifest.blind.jsonl']?.content);
      const other = contextOf(null, { 'm.jsonl': manifest });
      await run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 's3://media/exports/', '--out', 'c'], other.context);
      expect(other.written['c/manifest.blind.jsonl']?.content).not.toBe(first.written['a/manifest.blind.jsonl']?.content);
    });

    it('writes nothing when any of its files is there already', async () => {
      const { context, written } = contextOf(null, { 'm.jsonl': manifest, './blind-map.json': '{}', 'plan/copy-blind.sh': '' });
      // The current folder by default; the last file found is enough to write none.
      expect(await usage(run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 's3://media/exports/'], context))).toBe('exists');
      expect(await usage(run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 's3://media/exports/', '--out', 'plan'], context))).toBe('exists');
      expect(written).toEqual({});
    });

    it('fails when a line cannot be renamed, and refuses what it cannot read', async () => {
      const { context } = contextOf(null, { 'm.jsonl': manifest, 'map.json': '{"salt":"short"}' });
      expect((await run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--out', 'x'], context)).failed).toBe(true);
      expect(await usage(run(['blind', 'm.jsonl'], context))).toBe('usage');
      expect(await usage(run(['blind', 'm.jsonl', '--to', 'media/blind'], context))).toBe('bad_to');
      expect(await usage(run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--base', 'exports'], context))).toBe('bad_base');
      expect(await usage(run(['blind', 'm.jsonl', '--to', 's3://media/blind/', '--map', 'map.json'], context))).toBe('invalid');
      expect(await usage(run(['blind', 'missing.jsonl', '--to', 's3://media/blind/'], context))).toBe('unreadable');
    });
  });
});
