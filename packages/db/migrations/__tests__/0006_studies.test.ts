import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  layoutProblems,
  parseForm,
  parseSpec,
  planGroups,
  planTasks,
  PRESET_KEYS,
  PRESETS,
  presetForm,
  resolveForm,
  validateSpec,
  type FormDefinition,
  type Layout,
  type StudyItem,
  type StudySpec,
} from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { freezeSlice, removeSlice, saveSlice } from '../../src/slices';
import { getStudy, listStudies, publishStudy, saveStudy, setStudyStatus, validateStudy } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const VARIANTS = ['model-a', 'model-b', 'model-c'];
const FAMILIES = ['ugc', 'product', 'cinematic'];

/**
 * Cases of three items, one per variant, with what a real export gets wrong now and then: an item that lost its case
 * (its case then misses a partner), a variant twice in a case, an item without a variant, a missing reference input.
 * Fields of every kind, for the deal to balance over. Ids with a Turkish letter, so byte order matters.
 */
function items(count: number, offset = 0) {
  return Array.from({ length: count }, (_, n) => {
    const i = n + offset;
    const c = Math.floor(i / 3);
    let variant: string | undefined = VARIANTS[i % 3];
    if (c % 11 === 5 && i % 3 === 2) variant = 'model-a';
    if (c % 13 === 6 && i % 3 === 0) variant = undefined;
    return {
      id: `v-${String(i).padStart(4, '0')}${i % 17 === 0 ? 'ç' : ''}`,
      ...(c % 7 === 3 && i % 3 === 1 ? {} : { case: `c-${c}` }),
      ...(variant ? { variant } : {}),
      output: [{ type: 'text', text: `output ${i}` }],
      inputs: [{ role: 'prompt', type: 'text', text: `prompt ${c}` }, ...(i % 5 === 2 ? [] : [{ role: 'reference', type: 'text', text: `reference ${c}` }])],
      // duration_s differs inside a case, so a deal balanced over it shows which slot's fields it read.
      fields: { family: FAMILIES[c % 3], duration_s: (i % 4) + 1, reviewed: c % 2 === 0, tags: c % 5 === 0 ? ['el'] : [] },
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

async function importItems(t: Tx, dataset: string, list: unknown[], label = 'Kasım') {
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

/** A spec checked and its form resolved by core, as the console will send them. */
function checked(spec: Record<string, unknown>): { spec: Record<string, unknown>; form: FormDefinition } {
  const result = validateSpec(spec);
  if (!result.ok) throw new Error(`core refused the spec: ${JSON.stringify(result.problems)}`);
  return { spec, form: result.form };
}

const BINARY = { name: 'İkili', dataset: 'videos', slice: 'Hepsi', form: { preset: 'binary' } };
const AB = { name: 'A/B Kasım', dataset: 'videos', slice: 'Hepsi', form: { preset: 'ab_tie' }, pairing: { compare: ['model-a', 'model-b'] } };

async function frozenSlice(t: Tx, dataset: string, name = 'Hepsi', definition = {}) {
  const id = await saveSlice(t.rpc, dataset, { name, definition });
  await freezeSlice(t.rpc, id);
  return id;
}

/** A published study's tasks (slot items' ids) and groups, as the database wrote them. */
async function written(t: Tx, study: string) {
  const tasks = await t.rows<{ seq: number; ids: string[] }>(
    `select t.seq, array_agg(i.external_id order by ti.slot) as ids
     from public.tasks t join public.task_items ti on ti.task_id = t.id join public.items i on i.id = ti.item_id
     where t.study_id = $1 group by t.seq order by t.seq`,
    [study],
  );
  const groups = await t.rows<{ group: number; position: number; seq: number }>(
    `select g.number as "group", g.position, t.seq from public.group_tasks g join public.tasks t on t.id = g.task_id
     where g.study_id = $1 order by g.number, g.position`,
    [study],
  );
  return { tasks: tasks.map((r) => ({ seq: r.seq, items: r.ids })), groups };
}

/** The items of a study's slice, as core's planner reads them. */
async function sliceItems(t: Tx, study: string): Promise<StudyItem[]> {
  const rows = await t.rows<{ id: string; case_key: string | null; variant: string | null; fields: Record<string, unknown>; roles: string[] }>(
    `select i.external_id as id, i.case_key, i.variant, i.fields, coalesce(array_agg(p.role) filter (where p.slot = 'input'), '{}') as roles
     from public.slice_items si join public.items i on i.id = si.item_id left join public.item_parts p on p.item_id = i.id
     where si.slice_id = (select slice_id from public.studies where id = $1) group by i.id`,
    [study],
  );
  return rows.map((r) => ({ id: r.id, case: r.case_key, variant: r.variant, inputRoles: r.roles, fields: r.fields }));
}

describe('studies', () => {
  it('show a member of another organization nothing, and a visitor not even the tables', () =>
    inTx(async (t) => {
      const a = await setup(t, 'acme');
      await importItems(t, a.dataset, items(30));
      await frozenSlice(t, a.dataset);
      const { spec, form } = checked({ ...AB, grouping: { size: 3 } });
      const study = await saveStudy(t.rpc, a.org, { spec, form });
      await publishStudy(t.rpc, study);
      const b = await setup(t, 'globex');
      await t.as(b.editor);
      for (const table of ['forms', 'studies', 'tasks', 'task_items', 'groups', 'group_tasks']) {
        expect(await t.count(`public.${table}`, 'org_id = $1', [a.org]), table).toBe(0);
      }
      expect(await listStudies(t.rpc, a.org)).toEqual([]);
      expect(await getStudy(t.rpc, study)).toBeNull();
      expect(await codeOf(validateStudy(t.rpc, a.org, spec, form))).toBe('forbidden');
      expect(await codeOf(saveStudy(t.rpc, a.org, { spec, form }))).toBe('forbidden');
      expect(await codeOf(publishStudy(t.rpc, study))).toBe('forbidden');
      expect(await codeOf(setStudyStatus(t.rpc, study, 'paused'))).toBe('forbidden');
      await t.anon();
      for (const table of ['forms', 'studies', 'tasks', 'task_items', 'groups', 'group_tasks']) {
        expect(await t.errorOf(`select * from public.${table}`), table).toBe(DENIED);
      }
    }));

  it('are saved, published and moved by editors; a viewer may look and try a spec, nothing more', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importItems(t, dataset, items(12));
      await frozenSlice(t, dataset);
      const { spec, form } = checked(BINARY);
      const study = await saveStudy(t.rpc, org, { spec, form });
      await t.admin();
      const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
      await t.as(viewer);
      expect((await listStudies(t.rpc, org)).map((s) => s.name)).toEqual(['İkili']);
      expect(await validateStudy(t.rpc, org, spec, form)).toMatchObject({ ok: true, tasks: 12 });
      expect(await codeOf(saveStudy(t.rpc, org, { spec, form }))).toBe('forbidden');
      expect(await codeOf(saveStudy(t.rpc, org, { id: study, spec, form }))).toBe('forbidden');
      expect(await codeOf(publishStudy(t.rpc, study))).toBe('forbidden');
      expect(await codeOf(setStudyStatus(t.rpc, study, 'closed'))).toBe('forbidden');
      expect(await t.errorOf(`insert into public.forms (org_id, preset, version, definition, definition_hash) values ($1, 'binary', 1, '{}', $2)`, [org, 'a'.repeat(64)])).toBe(DENIED);
      expect(await t.errorOf(`update public.studies set name = 'x' where id = $1`, [study])).toBe(DENIED);
    }));

  it('save a draft with the spec as written, the form as core resolved it, and the values the spec leaves out', () =>
    inTx(async (t) => {
      const { org, dataset, editor } = await setup(t);
      await importItems(t, dataset, items(12));
      await frozenSlice(t, dataset);
      const { spec, form } = checked({ ...AB, name: 'Kasım karşılaştırması', grouping: { size: 2 }, seed: 'nov-1' });
      const study = await saveStudy(t.rpc, org, { spec, form });
      const record = await getStudy(t.rpc, study);
      expect(record).toMatchObject({ slug: 'kasim-karsilastirmasi', name: 'Kasım karşılaştırması', status: 'draft', slice: { name: 'Hepsi' }, form, spec, taskCount: null });
      const parsed = parseSpec(spec);
      if (!parsed.ok) throw new Error('core refused the spec');
      await t.admin();
      const row = await t.rows(`select language, response_mode, responses_per_task, grouping, pairing, seed, audience from public.studies where id = $1`, [study]);
      expect(row[0]).toEqual({
        language: parsed.spec.language,
        response_mode: parsed.spec.response_mode,
        responses_per_task: parsed.spec.responses_per_task,
        grouping: parsed.spec.grouping,
        pairing: parsed.spec.pairing,
        seed: parsed.spec.seed,
        audience: parsed.spec.audience,
      });
      await t.as(editor);

      // The same name again gets the next slug; the same form is one row; another form is another row.
      const again = await saveStudy(t.rpc, org, { spec, form });
      expect((await getStudy(t.rpc, again))?.slug).toBe('kasim-karsilastirmasi-2');
      expect(await t.count('public.forms', 'org_id = $1', [org])).toBe(1);
      const other = checked({ ...BINARY, name: 'Değişti' });
      expect(await saveStudy(t.rpc, org, { id: study, ...other })).toBe(study);
      expect(await getStudy(t.rpc, study)).toMatchObject({ name: 'Değişti', slug: 'kasim-karsilastirmasi', form: other.form, spec: other.spec });
      expect(await t.count('public.forms', 'org_id = $1', [org])).toBe(2);
    }));

  it('refuse a dataset or slice that is not there, a draft slice, a form of another preset, and a spec core would refuse', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importItems(t, dataset, items(6));
      await frozenSlice(t, dataset);
      await saveSlice(t.rpc, dataset, { name: 'Taslak', definition: {} });
      const save = (spec: Record<string, unknown>, form = checked(BINARY).form) => codeOf(saveStudy(t.rpc, org, { spec, form }));
      expect(await save({ ...BINARY, dataset: 'nope' })).toBe('not_found');
      expect(await save({ ...BINARY, slice: 'Yok' })).toBe('not_found');
      expect(await save({ ...BINARY, slice: 'Taslak' })).toBe('invalid');
      expect(await save({ ...BINARY, form: { preset: 'rating' } })).toBe('invalid');
      expect(await save({ ...BINARY, pairing: { all_pairs: true } })).toBe('invalid');
      expect(await save(BINARY, { ...checked(BINARY).form, questions: [] })).toBe('invalid');
      expect(await save({ ...BINARY, id: 'stray' })).toBe('invalid');
      expect(await codeOf(saveStudy(t.rpc, org, { id: '00000000-0000-4000-8000-000000000000', ...checked(BINARY) }))).toBe('not_found');
      // The dry run says what is missing instead of refusing.
      const { form } = checked(BINARY);
      expect(await validateStudy(t.rpc, org, { ...BINARY, dataset: 'nope' }, form)).toEqual({ ok: false, problems: [{ code: 'not_found', at: 'dataset' }] });
      expect(await validateStudy(t.rpc, org, { ...BINARY, slice: 'Yok' }, form)).toEqual({ ok: false, problems: [{ code: 'not_found', at: 'slice' }] });
      expect(await validateStudy(t.rpc, org, { ...BINARY, slice: 'Taslak' }, form)).toEqual({ ok: false, problems: [{ code: 'not_frozen', at: 'slice' }] });
      expect(await codeOf(validateStudy(t.rpc, org, { ...BINARY, seed: '' }, form))).toBe('invalid');
    }));

  it('tell before publishing how many items and tasks there will be, what is left out, and what would leak', () =>
    inTx(async (t) => {
      const { org, dataset, editor } = await setup(t);
      const list = items(30).map((item, i) => (i < 3 ? { ...item, output: [{ type: 'video', path: `clips/${item.variant ?? 'none'}/${i}.mp4` }] } : item));
      await importItems(t, dataset, list);
      await frozenSlice(t, dataset);
      await t.admin();
      await t.rows(`update public.dataset_fields set visibility = 'shown' where dataset_id = $1 and key = 'duration_s'`, [dataset]);
      await t.as(editor);
      const { spec, form } = checked({
        ...AB,
        form: { preset: 'ab_tie', show: { inputs: 'all', fields: ['family', 'duration_s', 'nope'] } },
        grouping: { size: 4, balance_by: ['family', 'colour'] },
      });
      const answer = await validateStudy(t.rpc, org, spec, form);
      const sql = await t.rows<{ id: string; case_key: string | null; variant: string | null; fields: Record<string, unknown> }>(
        `select external_id as id, case_key, variant, fields from public.items where dataset_id = $1`,
        [dataset],
      );
      const plan = planTasks(
        sql.map((r) => ({ id: r.id, case: r.case_key, variant: r.variant, inputRoles: [], fields: r.fields })),
        { layout: 'pair', pairing: { compare: ['model-a', 'model-b'] }, seed: '' },
      );
      expect(answer).toEqual({
        ok: true,
        items: 30,
        tasks: plan.tasks.length,
        groups: Math.ceil(plan.tasks.length / 4),
        report: plan.report,
        // family is hidden until someone shows it; nope and colour are not fields of the dataset; three paths name a variant.
        warnings: { hiddenFields: ['family'], unknownFields: ['colour', 'nope'], blindPaths: 3, mixedSources: [] },
      });
      // c-3 lost its model-b to a line without a case, and c-6 its model-a to an item without a variant: two cases miss
      // a partner. c-5 has model-a twice. Nine model-c items and the one without a variant are not compared.
      expect(plan.report).toEqual({ noCase: 1, otherVariant: 10, missingPartner: 2, ambiguous: 1, noReference: 0 });
    }));

  it('publish once: the slice frozen, the tasks made, the groups dealt; then the items and the form never change', () =>
    inTx(async (t) => {
      const { org, dataset, editor } = await setup(t);
      await importItems(t, dataset, items(30));
      const { spec, form } = checked({ ...AB, slice: { variants: ['model-a', 'model-b'] }, grouping: { size: 4 } });
      const study = await saveStudy(t.rpc, org, { spec, form });
      expect((await getStudy(t.rpc, study))?.slice).toBeNull();
      const counts = await publishStudy(t.rpc, study);
      const record = await getStudy(t.rpc, study);
      // A definition is frozen as a slice named after the study.
      expect(record).toMatchObject({ status: 'published', slice: { name: 'a-b-kasim' }, taskCount: counts.tasks, groupCount: counts.groups });
      expect(counts.groups).toBe(Math.ceil(counts.tasks / 4));
      expect(await t.count('public.slices', 'id = $1 and frozen_at is not null', [record?.slice?.id])).toBe(1);
      const sizes = await t.rows<{ size: number; n: string }>(
        `select g.size, (select count(*) from public.group_tasks x where x.study_id = g.study_id and x.number = g.number) as n from public.groups g where g.study_id = $1`,
        [study],
      );
      for (const s of sizes) expect(String(s.size)).toBe(s.n);

      expect(await codeOf(saveStudy(t.rpc, org, { id: study, spec, form }))).toBe('in_use');
      expect(await codeOf(publishStudy(t.rpc, study))).toBe('in_use');
      expect(await codeOf(removeSlice(t.rpc, record?.slice?.id as string))).toBe('in_use');
      await t.admin();
      const task = await t.value<string>(`select id from public.tasks where study_id = $1 limit 1`, [study]);
      const otherForm = await t.value<string>(
        `insert into public.forms (org_id, preset, version, definition, definition_hash) values ($1, 'ab', 1, '{"preset": "ab", "version": 1}', $2) returning id`,
        [org, 'b'.repeat(64)],
      );
      expect(await t.errorOf(`update public.task_items set slot = 1 where task_id = $1 and slot = 0`, [task])).toBe(DENIED);
      expect(await t.errorOf(`update public.tasks set seq = 999 where id = $1`, [task])).toBe(DENIED);
      expect(await t.errorOf(`update public.forms set preset = preset where id = $1`, [otherForm])).toBe(DENIED);
      expect(await t.errorOf(`update public.studies set form_id = $2 where id = $1`, [study, otherForm])).toBe('55006');
      const kept: [string, unknown][] = [
        ['seed', 'other'],
        ['spec', '{"name": "x"}'],
        ['pairing', '{"all_pairs": true}'],
        ['grouping', '{"size": 1}'],
        ['responses_per_task', 2],
        ['response_mode', 'shared'],
        ['language', 'en'],
        ['task_count', 999],
        ['group_count', 999],
        ['published_at', '2020-01-01T00:00:00Z'],
        ['slice_id', null],
        ['dataset_id', '00000000-0000-4000-8000-000000000000'],
      ];
      for (const [column, value] of kept) {
        expect(await t.errorOf(`update public.studies set ${column} = $2 where id = $1`, [study, value]), column).toBe('55006');
      }
      expect(await t.errorOf(`insert into public.tasks (org_id, study_id, seq, layout) values ($1, $2, 999, 'pair')`, [org, study])).toBe('55006');
      expect(await t.errorOf(`insert into public.groups (org_id, study_id, number, size) values ($1, $2, 999, 1)`, [org, study])).toBe('55006');
      await t.as(editor);
    }));

  it('refuse to publish a study with nothing to review, and leave nothing behind', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importItems(t, dataset, items(6));
      const empty = checked({ ...BINARY, name: 'Boş', slice: { variants: ['model-z'] } });
      const study = await saveStudy(t.rpc, org, empty);
      expect(await codeOf(publishStudy(t.rpc, study))).toBe('invalid');
      // A slice selecting items, but no task: a reference every item lacks.
      const noRef = checked({ ...BINARY, name: 'Referanssız', slice: {}, form: { preset: 'ref_rating', reference: { role: 'nope' } } });
      const second = await saveStudy(t.rpc, org, noRef);
      expect(await codeOf(publishStudy(t.rpc, second))).toBe('invalid');
      expect(await t.count('public.slices', 'dataset_id = $1', [dataset])).toBe(0);
      expect(await t.count('public.tasks', 'org_id = $1', [org])).toBe(0);
      expect((await getStudy(t.rpc, study))?.status).toBe('draft');
    }));

  it('move along the lifecycle only: publish, pause and resume, close; the same state again changes nothing', () =>
    inTx(async (t) => {
      const { org, dataset, editor } = await setup(t);
      await importItems(t, dataset, items(6));
      await frozenSlice(t, dataset);
      const study = await saveStudy(t.rpc, org, checked(BINARY));
      const status = async () => (await getStudy(t.rpc, study))?.status;
      expect(await codeOf(setStudyStatus(t.rpc, study, 'paused'))).toBe('in_use');
      expect(await codeOf(setStudyStatus(t.rpc, study, 'published'))).toBe('in_use');
      expect(await codeOf(setStudyStatus(t.rpc, study, 'draft' as 'paused'))).toBe('invalid');
      await publishStudy(t.rpc, study);
      await setStudyStatus(t.rpc, study, 'paused');
      expect(await status()).toBe('paused');
      await setStudyStatus(t.rpc, study, 'paused');
      expect(await status()).toBe('paused');
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'study.status' and target = $1`, [study])).toBe(1);
      await t.as(editor);
      await setStudyStatus(t.rpc, study, 'published');
      expect(await status()).toBe('published');
      await setStudyStatus(t.rpc, study, 'closed');
      expect(await getStudy(t.rpc, study)).toMatchObject({ status: 'closed', closedAt: expect.any(String) });
      expect(await codeOf(setStudyStatus(t.rpc, study, 'published'))).toBe('in_use');
      expect(await codeOf(setStudyStatus(t.rpc, study, 'paused'))).toBe('in_use');
      // A paused study may be closed without resuming.
      const second = await saveStudy(t.rpc, org, checked({ ...BINARY, name: 'İkinci' }));
      await publishStudy(t.rpc, second);
      await setStudyStatus(t.rpc, second, 'paused');
      await setStudyStatus(t.rpc, second, 'closed');
      expect((await getStudy(t.rpc, second))?.status).toBe('closed');
      await t.admin();
      expect(await t.errorOf(`update public.studies set status = 'draft', published_at = null, task_count = null where id = $1`, [study])).toBe('55006');
      // Only the status moves, and the database itself refuses the move.
      expect(await t.errorOf(`update public.studies set status = 'published', closed_at = null where id = $1`, [study])).toBe('55006');
    }));

  it('keep their items and slice: neither can be deleted from under a study, but a dataset or organization can go whole', () =>
    inTx(async (t) => {
      const { org, dataset } = await setup(t);
      await importItems(t, dataset, items(12));
      const slice = await frozenSlice(t, dataset);
      const study = await saveStudy(t.rpc, org, checked({ ...BINARY, slice: { variants: ['model-a'] } }));
      await publishStudy(t.rpc, study);
      const draft = await saveStudy(t.rpc, org, checked({ ...BINARY, name: 'Taslak' }));
      expect(await codeOf(removeSlice(t.rpc, slice))).toBe('in_use');
      await t.admin();
      // Checked at commit, which a test never reaches: run the check now, then put it back.
      const thenCommit = (statement: string) => t.errorOf(`${statement}; set constraints all immediate; set constraints all deferred`);
      const item = await t.value<string>(`select ti.item_id from public.task_items ti join public.tasks k on k.id = ti.task_id where k.study_id = $1 limit 1`, [study]);
      // A single task has no slot b: adding one to a published study is refused.
      const task = await t.value<string>(`select id from public.tasks where study_id = $1 limit 1`, [study]);
      expect(await t.errorOf(`insert into public.task_items (task_id, org_id, slot, item_id) values ($1, $2, 1, $3)`, [task, org, item])).toBe('55006');
      expect(await thenCommit(`delete from public.items where id = '${item}'`)).toBe('23503');
      expect(await thenCommit(`delete from public.slices where id = '${slice}'`)).toBe('23503');
      const form = await t.value<string>(`select form_id from public.studies where id = $1`, [draft]);
      expect(await thenCommit(`delete from public.forms where id = '${form}'`)).toBe('23503');

      const other = await setup(t, 'beta');
      await importItems(t, other.dataset, items(9));
      const otherStudy = await saveStudy(t.rpc, other.org, checked({ ...AB, slice: {}, grouping: { size: 2 } }));
      await publishStudy(t.rpc, otherStudy);
      await t.admin();
      expect(await thenCommit(`delete from public.datasets where id = '${dataset}'`)).toBeNull();
      expect(await t.count('public.studies', 'org_id = $1', [org])).toBe(0);
      expect(await thenCommit(`delete from public.organizations where id = '${other.org}'`)).toBeNull();
      for (const table of ['forms', 'studies', 'tasks', 'task_items', 'groups', 'group_tasks']) {
        expect(await t.count(`public.${table}`, 'org_id = any($1)', [[org, other.org]]), table).toBe(table === 'forms' ? 1 : 0);
      }
    }));
});

describe('the database\'s tasks and groups', () => {
  it('are the TypeScript reference\'s, task for task and group for group, for every layout, pairing, reference and deal', () =>
    inTx(async (t) => {
      const { org, dataset, editor } = await setup(t);
      await importItems(t, dataset, items(150));
      await importItems(t, dataset, items(60, 400), 'Aralık');
      await frozenSlice(t, dataset);
      const specs: Record<string, unknown>[] = [
        { ...BINARY, name: 's1', seed: 'nov-1' },
        { ...BINARY, name: 's2', form: { preset: 'rating' }, slice: { sample: { size: 40, seed: 's1' } }, grouping: { size: 7 } },
        { ...BINARY, name: 's3', form: { preset: 'ref_rating' }, grouping: { size: 10, balance_by: ['family'] } },
        { ...AB, name: 'p1', seed: 'dec-7', grouping: { size: 9, balance_by: ['family', 'reviewed'] } },
        { ...AB, name: 'p2', form: { preset: 'ab' }, pairing: { compare: ['model-b', 'model-c'] }, slice: { where: { family: ['ugc', 'product'] } }, grouping: { size: 5, seed: 'g', balance_by: ['duration_s'] } },
        { ...AB, name: 'p3', form: { preset: 'ab_graded' }, pairing: { all_pairs: true }, grouping: { size: 25, balance_by: ['tags'] } },
        { ...AB, name: 'p4', form: { preset: 'ref_closer' }, pairing: { compare: ['model-a', 'model-c'] }, seed: 'ş:ğ' },
        { ...AB, name: 'p5', form: { preset: 'real_or_generated', layout: 'pair' }, pairing: { all_pairs: true }, slice: { variants: ['model-a', 'model-b'], imports: ['Aralık'] }, grouping: { size: 1000 } },
      ];
      for (const raw of specs) {
        const { spec, form } = checked(raw);
        const parsed = parseSpec(spec);
        if (!parsed.ok) throw new Error('core refused the spec');
        const s: StudySpec = parsed.spec;
        const dryRun = await validateStudy(t.rpc, org, spec, form);
        const study = await saveStudy(t.rpc, org, { spec, form });
        const counts = await publishStudy(t.rpc, study);
        await t.admin();
        const sliceList = await sliceItems(t, study);
        const db = await written(t, study);
        await t.as(editor);

        const plan = planTasks(sliceList, { layout: form.layout, ...(form.reference ? { referenceRole: form.reference.role } : {}), ...(s.pairing ? { pairing: s.pairing } : {}), seed: s.seed });
        const label = String(raw.name);
        expect(db.tasks, label).toEqual(plan.tasks.map((task) => ({ seq: task.seq, items: task.items })));
        expect(dryRun, label).toMatchObject({ ok: true, tasks: plan.tasks.length, report: plan.report });
        expect(counts.tasks, label).toBe(plan.tasks.length);
        const groups = s.grouping ? planGroups(plan.tasks, sliceList, s.grouping, s.seed).sort((a, b) => a.group - b.group || a.position - b.position) : [];
        expect(db.groups, label).toEqual(groups);
        expect(counts.groups, label).toBe(s.grouping ? Math.ceil(plan.tasks.length / s.grouping.size) : null);
      }
    }));
});

describe('the database\'s pairs', () => {
  it('put the smaller variant by bytes in slot a whatever collation the columns have', () =>
    inTx(async (t) => {
      const { org, dataset, editor } = await setup(t);
      const variants = ['a', 'B', 'Ç', '_x'];
      await importItems(t, dataset, ['k1', 'k2'].flatMap((c) => variants.map((variant, v) => ({ id: `${c}-${v}`, case: c, variant, output: [{ type: 'text', text: 'o' }] }))));
      await frozenSlice(t, dataset);
      await t.admin();
      // A hosted database is not in the C locale: make the columns sort the English way, as en_US would.
      await t.rows(`alter table public.items alter column variant type text collate "en-x-icu"`);
      await t.rows(`alter table public.items alter column external_id type text collate "en-x-icu"`);
      const english = await t.rows<{ variant: string }>(`select distinct variant from public.items where dataset_id = $1 order by variant`, [dataset]);
      expect(english.map((r) => r.variant)).not.toEqual(['B', '_x', 'a', 'Ç']);
      await t.as(editor);
      const { spec, form } = checked({ ...AB, form: { preset: 'ab' }, pairing: { all_pairs: true } });
      const study = await saveStudy(t.rpc, org, { spec, form });
      await publishStudy(t.rpc, study);
      await t.admin();
      const db = await written(t, study);
      const plan = planTasks(await sliceItems(t, study), { layout: 'pair', pairing: { all_pairs: true }, seed: '' });
      expect(db.tasks).toEqual(plan.tasks.map((task) => ({ seq: task.seq, items: task.items })));
      // Bytes: "B" < "_x" < "a" < "Ç". Every pair of k1 has the smaller of its two variants in slot a.
      const variantOf = (id: string) => variants[Number(id.split('-')[1])] as string;
      const order = ['B', '_x', 'a', 'Ç'];
      for (const task of db.tasks) expect(order.indexOf(variantOf(task.items[0] as string))).toBeLessThan(order.indexOf(variantOf(task.items[1] as string)));
      expect(db.tasks).toHaveLength(12);
    }));
});

describe('study specs and forms', () => {
  it('are accepted and refused by the database exactly as core accepts and refuses them', () =>
    inTx(async (t) => {
      await t.admin();
      const base = { name: 'Kasım', dataset: 'videos', slice: 'Hepsi', form: { preset: 'binary' } };
      const cases: [unknown, Layout][] = [
        [base, 'single'],
        [{ ...base, pairing: { compare: ['model-a', 'model-b'] } }, 'pair'],
        [{ ...base, pairing: { compare: ['model-a', 'model-b'] } }, 'single'],
        [base, 'pair'],
        [{ ...base, pairing: { all_pairs: true } }, 'pair'],
        [{ ...base, pairing: { all_pairs: false } }, 'pair'],
        [{ ...base, pairing: {} }, 'pair'],
        [{ ...base, pairing: { compare: ['model-a', 'model-b'], all_pairs: true } }, 'pair'],
        [{ ...base, pairing: { compare: ['model-a', 'model-a'] } }, 'pair'],
        [{ ...base, pairing: { compare: ['model-a'] } }, 'pair'],
        [{ ...base, pairing: { compare: ['', 'b'] } }, 'pair'],
        [{ ...base, name: '' }, 'single'],
        [{ ...base, name: ' Kasım' }, 'single'],
        [{ ...base, name: 'Kasım\t' }, 'single'],
        [{ ...base, name: 'Ç'.repeat(120) }, 'single'],
        [{ ...base, name: 'Ç'.repeat(121) }, 'single'],
        [{ ...base, name: 7 }, 'single'],
        [{ ...base, language: 'en' }, 'single'],
        [{ ...base, language: 'de' }, 'single'],
        [{ ...base, dataset: 'Videos' }, 'single'],
        [{ ...base, slice: '' }, 'single'],
        [{ ...base, slice: 'x'.repeat(81) }, 'single'],
        [{ ...base, slice: { sample: { size: 10, seed: 's' } } }, 'single'],
        [{ ...base, slice: { sample: { size: 0, seed: 's' } } }, 'single'],
        [{ ...base, slice: [] }, 'single'],
        [{ ...base, form: [] }, 'single'],
        [{ ...base, form: undefined }, 'single'],
        [{ ...base, audience: { kind: 'internal' } }, 'single'],
        [{ ...base, audience: { kind: 'panel' } }, 'single'],
        [{ ...base, responses_per_task: 3 }, 'single'],
        [{ ...base, responses_per_task: 3.0 }, 'single'],
        [{ ...base, responses_per_task: 2.5 }, 'single'],
        [{ ...base, responses_per_task: 21 }, 'single'],
        [{ ...base, responses_per_task: '3' }, 'single'],
        [{ ...base, response_mode: 'shared' }, 'single'],
        [{ ...base, response_mode: 'shared', responses_per_task: 2 }, 'single'],
        [{ ...base, response_mode: 'together' }, 'single'],
        [{ ...base, grouping: { size: 100, seed: 'g', balance_by: ['family'] } }, 'single'],
        [{ ...base, grouping: { size: 0 } }, 'single'],
        [{ ...base, grouping: { seed: 'g' } }, 'single'],
        [{ ...base, grouping: { size: 10, balance_by: [] } }, 'single'],
        [{ ...base, grouping: { size: 10, balance_by: ['a', 'a'] } }, 'single'],
        [{ ...base, grouping: { size: 10, balance_by: ['a', 'b', 'c', 'd', 'e', 'f'] } }, 'single'],
        [{ ...base, grouping: { size: 10, colour: 1 } }, 'single'],
        [{ ...base, grouping: { size: 10, seed: '' } }, 'single'],
        [{ ...base, seed: 'nov-1' }, 'single'],
        [{ ...base, seed: '' }, 'single'],
        [{ ...base, seed: null }, 'single'],
        [{ ...base, pairing: null }, 'single'],
        [{ ...base, budget_cap: 100 }, 'single'],
        [{}, 'single'],
      ];
      for (const [spec, layout] of cases) {
        const parsed = parseSpec(spec);
        const core = parsed.ok && layoutProblems(parsed.spec, { layout, questions: [] }).length === 0;
        const sql = (await t.value<string | null>(`select private.study_spec_problem($1, $2)`, [JSON.stringify(spec), layout])) === null;
        expect(sql, `${JSON.stringify(spec)} (${layout})`).toBe(core);
      }
    }));

  it('take a form only complete, as core\'s parseForm returns it, and refuse what core refuses', () =>
    inTx(async (t) => {
      await t.admin();
      const forms: unknown[] = [];
      for (const preset of PRESET_KEYS) for (const layout of PRESETS[preset].layouts) forms.push(presetForm(preset, { locale: 'tr', layout }));
      const resolved = (input: unknown) => {
        const result = resolveForm(input, { locale: 'en' });
        if (!result.ok) throw new Error(JSON.stringify(result.problems));
        return result.form;
      };
      const tagsAndNote = resolved({ preset: 'binary', questions: [{}, { type: 'multi', key: 'focus', label: 'Focus' }, { type: 'text', key: 'note', label: 'Note' }] });
      forms.push(tagsAndNote, resolved({ preset: 'rubric', questions: [{ key: 'a1', label: 'One' }, { key: 'a2', label: 'Two' }] }));
      const binary = presetForm('binary', { locale: 'tr' });
      const ab = presetForm('ab_tie', { locale: 'tr' });
      const q0 = binary.questions[0] as FormDefinition['questions'][number] & { options: { key: string; label: string }[] };
      const multi = tagsAndNote.questions[1] as Record<string, unknown>;
      const choice = (options: unknown) => ({ ...binary, questions: [{ ...q0, options }] });
      forms.push(
        { ...binary, version: 2 },
        { ...binary, layout: 'set' },
        { ...binary, preset: 'mushra' },
        { ...binary, extra: true },
        { ...binary, behaviour: undefined },
        { ...binary, show: { inputs: 'all' } },
        { ...binary, show: { inputs: 'some', fields: [] } },
        { ...binary, show: { inputs: ['prompt', 'Bad'], fields: [] } },
        { ...binary, show: { inputs: ['prompt'], fields: ['family', 'bad key'] } },
        { ...binary, show: { inputs: 'none', fields: ['family'] } },
        { ...binary, behaviour: { minViewMs: 70_000, autoAdvance: true, allowSkip: false } },
        { ...binary, behaviour: { minViewMs: 1500, autoAdvance: false, allowSkip: true } },
        { ...binary, behaviour: { minViewMs: 1.5, autoAdvance: true, allowSkip: false } },
        { ...binary, reference: { role: 'reference' } },
        { ...binary, reference: { role: 'Reference' } },
        { ...binary, questions: [] },
        { ...binary, questions: Array.from({ length: 9 }, (_, i) => ({ ...q0, key: `q${i}` })) },
        { ...binary, questions: [q0, q0] },
        { ...binary, questions: [{ ...q0, label: '   ' }] },
        { ...binary, questions: [{ ...q0, label: 'x'.repeat(201) }] },
        { ...binary, questions: [{ ...q0, key: 'Bad' }] },
        { ...binary, questions: [{ ...q0, required: undefined }] },
        { ...binary, questions: [{ ...q0, type: 'slider' }] },
        { ...binary, questions: [{ ...q0, colour: 'red' }] },
        choice([{ key: 'yes', label: 'Evet' }]),
        choice(Array.from({ length: 10 }, (_, i) => ({ key: `o${i}`, label: `O${i}` }))),
        choice([{ key: 'yes', label: 'Evet' }, { key: 'yes', label: 'Yine' }]),
        choice([{ key: 'yes', label: 'Evet', tone: 'loud' }, { key: 'no', label: 'Hayır' }]),
        choice([{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]),
        { ...ab, questions: [{ ...ab.questions[0], options: [{ key: 'a', label: 'A' }, { key: 'yes', label: 'Evet' }] }] },
        { ...ab, questions: [{ ...ab.questions[0], options: [{ key: 'a', label: 'A' }, { key: 'tie', label: 'Eşit' }] }] },
        { ...ab, questions: [{ ...ab.questions[0], options: [{ key: 'good', label: 'İyi' }, { key: 'bad', label: 'Kötü' }] }] },
        { ...tagsAndNote, questions: [q0, { ...multi, options: [], allowCustom: false }] },
        { ...tagsAndNote, questions: [q0, { ...multi, min: 3, max: 2 }] },
        { ...tagsAndNote, questions: [q0, { ...multi, options: [{ key: 'x', label: 'X' }], allowCustom: false, max: 2 }] },
        { ...tagsAndNote, questions: [q0, { ...multi, options: [{ key: 'x', label: 'X' }], allowCustom: false, min: 1, max: 1 }] },
        { ...tagsAndNote, questions: [q0, { ...multi, allowCustom: undefined }] },
        { ...presetForm('rating', { locale: 'tr' }), questions: [{ ...presetForm('rating', { locale: 'tr' }).questions[0], max: 6 }] },
        { ...presetForm('rating', { locale: 'tr' }), questions: [{ ...presetForm('rating', { locale: 'tr' }).questions[0], min: 0 }] },
        { ...presetForm('comment', { locale: 'tr' }), questions: [{ ...presetForm('comment', { locale: 'tr' }).questions[0], maxLength: 0 }] },
        { ...presetForm('comment', { locale: 'tr' }), questions: [{ ...presetForm('comment', { locale: 'tr' }).questions[0], maxLength: 10_000 }] },
        null,
        [],
      );
      for (const form of forms) {
        const parsed = parseForm(form);
        // The database stores forms as core resolves them: valid, and with every default written out.
        const core = parsed.ok && isDeepStrictEqual(JSON.parse(JSON.stringify(parsed.form)), JSON.parse(JSON.stringify(form)));
        const sql = (await t.value<string | null>(`select private.form_problem($1)`, [JSON.stringify(form)])) === null;
        expect(sql, JSON.stringify(form)).toBe(core);
      }
    }));
});
