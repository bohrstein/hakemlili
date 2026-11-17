import { describe, expect, it } from 'vitest';
import { coincidences, insightRows, krippendorffAlpha, validateSpec, type Coincidence, type FormDefinition, type RawInsightRow } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { insight } from '../../src/insights';
import { DbError } from '../../src/rpc';
import { publishStudy, saveStudy } from '../../src/studies';
import { inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const codeOf = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

/** Five items, two families, and a list field: an item in two languages is in both groups. */
const LANGS = [['tr', 'en'], ['tr'], ['en'], ['tr', 'en'], ['tr']];
const ITEMS = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id, index) => ({ id, output: [{ type: 'text', text: `${index}` }], fields: { family: index < 3 ? 'ugc' : 'product', langs: LANGS[index] } }));

/** A verdict, a score of five and free-less tags, answered by three reviewers. */
const SPEC = {
  name: 'Uyum',
  dataset: 'texts',
  slice: {},
  form: {
    preset: 'binary',
    questions: [
      {},
      { type: 'multi', key: 'tags', label: 'Etiketler', options: [{ key: 'blur', label: 'Bulanık' }, { key: 'noise', label: 'Gürültü' }, { key: 'hands', label: 'Eller' }], allowCustom: false },
    ],
  },
  responses_per_task: 3,
};

type Answer = { verdict: string; tags?: string[] };
/** What each reviewer said about each item; r3 left p5 alone. */
const ANSWERS: Record<string, Record<string, Answer>> = {
  r1: { p1: { verdict: 'good', tags: ['blur', 'noise'] }, p2: { verdict: 'good' }, p3: { verdict: 'bad', tags: ['hands'] }, p4: { verdict: 'bad', tags: ['blur', 'hands', 'noise'] }, p5: { verdict: 'good' } },
  r2: { p1: { verdict: 'good', tags: ['noise', 'blur'] }, p2: { verdict: 'bad', tags: ['blur'] }, p3: { verdict: 'bad', tags: ['hands', 'noise'] }, p4: { verdict: 'bad' }, p5: { verdict: 'good', tags: ['blur'] } },
  r3: { p1: { verdict: 'good' }, p2: { verdict: 'good', tags: ['hands', 'blur'] }, p3: { verdict: 'bad' }, p4: { verdict: 'good', tags: ['blur', 'noise'] } },
};

type World = { org: string; editor: Person; reviewers: Record<string, Person>; study: string; form: FormDefinition };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const reviewers = { r1: await t.memberOf(org, 'r1@acme.test', 'viewer'), r2: await t.memberOf(org, 'r2@acme.test', 'viewer'), r3: await t.memberOf(org, 'r3@acme.test', 'viewer') };
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Texts', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Texts');
  const bytes = manifest(ITEMS);
  const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  const checked = validateSpec(SPEC);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  const study = await saveStudy(t.rpc, org, { spec: SPEC, form: checked.form });
  await publishStudy(t.rpc, study);
  await t.admin();
  const tasks = await t.rows<{ id: string; item: string }>(
    `select t.id, i.external_id as item from public.tasks t join public.task_items ti on ti.task_id = t.id join public.items i on i.id = ti.item_id where t.study_id = $1`,
    [study],
  );
  for (const [name, person] of Object.entries(reviewers)) {
    await t.as(person);
    await deskQueue(t.rpc, study, { limit: 50 });
    for (const task of tasks) {
      const answer = ANSWERS[name]?.[task.item];
      if (answer) await submitAnswers(t.rpc, task.id, answer);
    }
  }
  await t.as(editor);
  return { org, editor, reviewers, study, form: checked.form };
}

/** The coincidences in a fixed order, the weights rounded: the database's numeric and core's float differ in the last places. */
const tidy = (matrix: readonly Coincidence[]) =>
  [...matrix].map((c) => ({ a: c.a, b: c.b, weight: Math.round(c.weight * 1e9) / 1e9 })).sort((x, y) => (x.a + x.b < y.a + y.b ? -1 : 1));

describe('agreement', () => {
  it('is the coincidence matrix of the tasks answered twice or more, as core counts it, and alpha from it', () =>
    inTx(async (t) => {
      const w = await world(t);
      const units = ['p1', 'p2', 'p3', 'p4', 'p5'].map((item) => Object.values(ANSWERS).flatMap((by) => (by[item] ? [by[item].verdict] : [])));
      const [row] = (await insight(t.rpc, { study: w.study, question: 'verdict', measure: 'agreement' })).rows as Extract<RawInsightRow, { coincidences: unknown }>[];
      // Five tasks with two answers or more; fourteen answers in them.
      expect(row).toMatchObject({ group: {}, n: 14, units: 5 });
      expect(tidy(row?.coincidences ?? [])).toEqual(tidy(coincidences(units)));
      const [made] = insightRows('agreement', [row as RawInsightRow]);
      expect(made?.agreement?.alpha).toBeCloseTo(krippendorffAlpha(coincidences(units), 'nominal')?.alpha ?? NaN, 9);
    }));

  it('is counted within each group, and a group of one reviewer has no task answered twice', () =>
    inTx(async (t) => {
      const w = await world(t);
      const byFamily = (await insight(t.rpc, { study: w.study, question: 'verdict', measure: 'agreement', by: ['field:family'] })).rows as Extract<RawInsightRow, { units: number }>[];
      expect(byFamily.map((g) => [g.group['field:family'], g.n, g.units])).toEqual([
        ['product', 5, 2],
        ['ugc', 9, 3],
      ]);
      const byReviewer = (await insight(t.rpc, { study: w.study, question: 'verdict', measure: 'agreement', by: ['reviewer'] })).rows as Extract<RawInsightRow, { units: number }>[];
      expect(byReviewer.map((g) => [g.n, g.units, g.coincidences.length])).toEqual([
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]);
    }));

  it('is counted in each group of a list field from that group\'s answers only', () =>
    inTx(async (t) => {
      const w = await world(t);
      const rows = (await insight(t.rpc, { study: w.study, question: 'verdict', measure: 'agreement', by: ['field:langs'] })).rows as Extract<RawInsightRow, { coincidences: unknown }>[];
      for (const lang of ['en', 'tr']) {
        const items = ['p1', 'p2', 'p3', 'p4', 'p5'].filter((_, index) => LANGS[index]?.includes(lang));
        const units = items.map((item) => Object.values(ANSWERS).flatMap((by) => (by[item] ? [by[item].verdict] : [])));
        const row = rows.find((r) => r.group['field:langs'] === lang);
        expect(tidy(row?.coincidences ?? []), lang).toEqual(tidy(coincidences(units)));
        expect(row?.units, lang).toBe(items.length);
      }
    }));

  it('belongs to a choice or a score, not to labels or a text', () =>
    inTx(async (t) => {
      const w = await world(t);
      expect(await codeOf(insight(t.rpc, { study: w.study, question: 'tags', measure: 'agreement' }))).toBe('invalid');
      expect(await codeOf(insight(t.rpc, { study: w.study, question: 'verdict', measure: 'cooccurrence' }))).toBe('invalid');
    }));
});

describe('labels picked together', () => {
  it('are every two labels of one response, each pair once, and how many responses picked both', () =>
    inTx(async (t) => {
      const w = await world(t);
      const [row] = (await insight(t.rpc, { study: w.study, question: 'tags', measure: 'cooccurrence' })).rows as Extract<RawInsightRow, { together: unknown }>[];
      // Fourteen responses. blur and noise together in four (r1 p1, r2 p1, r1 p4, r3 p4).
      expect(row).toEqual({
        group: {},
        n: 14,
        together: [
          { a: 'blur', b: 'noise', n: 4 },
          { a: 'blur', b: 'hands', n: 2 },
          { a: 'hands', b: 'noise', n: 2 },
        ],
      });
      // In a list field's group, only that group's responses: en is p1, p3 and p4 (nine), tr is p1, p2, p4 and p5 (eleven).
      const byLang = (await insight(t.rpc, { study: w.study, question: 'tags', measure: 'cooccurrence', by: ['field:langs'] })).rows as Extract<RawInsightRow, { together: unknown }>[];
      expect(byLang.map((g) => [g.group['field:langs'], g.n, g.together.find((p) => p.a === 'blur' && p.b === 'noise')?.n])).toEqual([
        ['en', 9, 4],
        ['tr', 11, 4],
      ]);
      const byFamily = (await insight(t.rpc, { study: w.study, question: 'tags', measure: 'cooccurrence', by: ['field:family'] })).rows;
      expect(byFamily).toEqual([
        { group: { 'field:family': 'product' }, n: 5, together: [{ a: 'blur', b: 'noise', n: 2 }, { a: 'blur', b: 'hands', n: 1 }, { a: 'hands', b: 'noise', n: 1 }] },
        { group: { 'field:family': 'ugc' }, n: 9, together: [{ a: 'blur', b: 'noise', n: 2 }, { a: 'blur', b: 'hands', n: 1 }, { a: 'hands', b: 'noise', n: 1 }] },
      ]);
    }));
});

describe('agreement on a score per item', () => {
  it('takes each item of a task as a unit of its own', () =>
    inTx(async (t) => {
      await t.admin();
      const org = await t.org('acme');
      const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
      const r1 = await t.memberOf(org, 'r1@acme.test', 'viewer');
      const r2 = await t.memberOf(org, 'r2@acme.test', 'viewer');
      await t.as(editor);
      const connection = await saveConnection(t.rpc, org, { name: 'TTS', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
      const dataset = await createDataset(t.rpc, org, connection, 'TTS');
      const items = ['c1', 'c2'].flatMap((c) => ['m1', 'm2', 'm3'].map((v, i) => ({ id: `${c}-${v}`, case: c, variant: v, output: [{ type: 'text', text: `${c} ${i}` }], inputs: [{ role: 'reference', type: 'text', text: c }] })));
      const bytes = manifest(items);
      await runImport(t.rpc, await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length }), read(bytes));
      const spec = { name: 'Ses', dataset: 'tts', slice: {}, form: { preset: 'multi_ref' }, pairing: { compare: ['m1', 'm2', 'm3'] }, responses_per_task: 2 };
      const checked = validateSpec(spec);
      if (!checked.ok) throw new Error('refused');
      const study = await saveStudy(t.rpc, org, { spec, form: checked.form });
      await publishStudy(t.rpc, study);
      await t.admin();
      const tasks = await t.rows<{ id: string; kase: string }>(
        `select t.id, i.case_key as kase from public.tasks t join public.task_items ti on ti.task_id = t.id and ti.slot = 0 join public.items i on i.id = ti.item_id where t.study_id = $1 order by i.case_key`,
        [study],
      );
      const scores: Record<string, Record<string, Record<string, number>>> = { r1: { c1: { a: 80, b: 50, c: 20 }, c2: { a: 70, b: 60, c: 10 } }, r2: { c1: { a: 90, b: 40, c: 20 }, c2: { a: 30, b: 60, c: 0 } } };
      for (const [name, person] of [['r1', r1], ['r2', r2]] as const) {
        await t.as(person);
        await deskQueue(t.rpc, study, { limit: 50 });
        for (const task of tasks) await submitAnswers(t.rpc, task.id, { scores: scores[name]?.[task.kase] ?? {} });
      }
      await t.as(editor);
      const [row] = (await insight(t.rpc, { study, question: 'scores', measure: 'agreement' })).rows as Extract<RawInsightRow, { coincidences: unknown }>[];
      // Two tasks of three items, each scored twice: six units of two answers.
      const units = ['c1', 'c2'].flatMap((kase) => ['a', 'b', 'c'].map((slot) => [scores.r1?.[kase]?.[slot] as number, scores.r2?.[kase]?.[slot] as number]));
      expect(row).toMatchObject({ n: 12, units: 6 });
      expect(tidy(row?.coincidences ?? [])).toEqual(tidy(coincidences(units)));
      expect(insightRows('agreement', [row as RawInsightRow], { metric: 'interval' })[0]?.agreement?.alpha).toBeCloseTo(krippendorffAlpha(coincidences(units), 'interval')?.alpha ?? NaN, 9);
    }));
});
