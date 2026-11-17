import { describe, expect, it } from 'vitest';
import { insightRows, presetForm, validateAnswers, validateSpec, type FormDefinition, type InsightQuery } from '@hakemli/core';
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

const ITEMS = ['ugc', 'ugc', 'product', 'product'].map((family, index) => ({ id: `s-${index + 1}`, variant: index % 2 ? 'model-b' : 'model-a', output: [{ type: 'text', text: String(index) }], fields: { family } }));

/** What the two reviewers scored each item (r2 leaves s-4). */
const SCORES: Record<string, Record<string, number>> = {
  r1: { 's-1': 0, 's-2': 55, 's-3': 90, 's-4': 100 },
  r2: { 's-1': 9, 's-2': 59, 's-3': 100 },
};

type World = { org: string; editor: Person; r1: Person; r2: Person; study: string; form: FormDefinition };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const r1 = await t.memberOf(org, 'r1@acme.test', 'viewer');
  const r2 = await t.memberOf(org, 'r2@acme.test', 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Videos');
  const bytes = manifest(ITEMS);
  const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  const spec = { name: 'Puan', dataset: 'videos', slice: {}, form: { preset: 'slider' }, responses_per_task: 2 };
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  const study = await saveStudy(t.rpc, org, { spec, form: checked.form });
  await publishStudy(t.rpc, study);
  return { org, editor, r1, r2, study, form: checked.form };
}

async function tasksOf(t: Tx, study: string): Promise<{ id: string; item: string }[]> {
  await t.admin();
  return t.rows<{ id: string; item: string }>(
    `select t.id, i.external_id as item from public.tasks t join public.task_items ti on ti.task_id = t.id join public.items i on i.id = ti.item_id where t.study_id = $1`,
    [study],
  );
}

async function score(t: Tx, w: World) {
  const tasks = await tasksOf(t, w.study);
  for (const [name, person] of [['r1', w.r1], ['r2', w.r2]] as const) {
    await t.as(person);
    await deskQueue(t.rpc, w.study, { limit: 50 });
    for (const task of tasks) {
      const value = SCORES[name]?.[task.item];
      if (value !== undefined) await submitAnswers(t.rpc, task.id, { score: value });
    }
  }
  return tasks;
}

const codeOf = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

describe('a slider form', () => {
  it('is accepted by the database as core resolves it, and refused with another range', () =>
    inTx(async (t) => {
      await t.admin();
      const form = presetForm('slider', { locale: 'tr' });
      const problem = (f: unknown) => t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify(f)]);
      expect(await problem(form)).toBeNull();
      const withQuestion = (over: Record<string, unknown>) => ({ ...form, questions: [{ ...form.questions[0], ...over }] });
      expect(await problem(withQuestion({ max: 10 }))).toBe('questions');
      expect(await problem(withQuestion({ min: 1 }))).toBe('questions');
      expect(await problem(withQuestion({ options: [] }))).toBe('questions');
      expect(await problem(withQuestion({ minLabel: ' ' }))).toBe('questions');
      // A type the database does not know yet stays refused.
      expect(await problem(withQuestion({ type: 'mark' }))).toBe('questions');
      expect(await problem({ ...form, preset: 'mark' })).toBe('preset');
    }));
});

describe('a slider\'s answer', () => {
  it('is checked by the database as core checks it: a whole number from 0 to 100, 0 included', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.admin();
      for (const given of [{ score: 0 }, { score: 100 }, { score: 37 }, { score: 101 }, { score: -1 }, { score: 50.5 }, { score: '50' }, {}, { score: null }]) {
        const core = validateAnswers(w.form, given);
        const db = await t.value<{ problem?: string; answers?: unknown }>(`select private.answers_check($1::jsonb, $2::jsonb)`, [JSON.stringify(w.form), JSON.stringify(given)]);
        expect(db.problem ?? null, JSON.stringify(given)).toBe(core.ok ? null : (core.problems[0]?.code ?? null));
        if (core.ok) expect(db.answers).toEqual(core.answers);
      }
    }));

  it('is kept as a number with its response, and refused out of range at the desk', () =>
    inTx(async (t) => {
      const w = await world(t);
      const tasks = await score(t, w);
      await t.admin();
      const stored = await t.rows<{ item: string; value: string }>(
        `select i.external_id as item, a.value_num::text as value from public.answers a join public.items i on i.id = a.item_id
         join auth.users u on u.id = (select r.user_id from public.responses r where r.id = a.response_id)
         where a.study_id = $1 and u.email = 'r1@acme.test' order by i.external_id`,
        [w.study],
      );
      expect(stored).toEqual([
        { item: 's-1', value: '0' },
        { item: 's-2', value: '55' },
        { item: 's-3', value: '90' },
        { item: 's-4', value: '100' },
      ]);
      await t.as(w.r2);
      const left = tasks.find((task) => task.item === 's-4')?.id as string;
      expect(await codeOf(submitAnswers(t.rpc, left, { score: 101 }))).toBe('invalid');
      expect(await codeOf(submitAnswers(t.rpc, left, { score: 12.5 }))).toBe('invalid');
    }));
});

describe('a slider\'s results', () => {
  it('are its mean with the median, and its spread counted in tens', () =>
    inTx(async (t) => {
      const w = await world(t);
      await score(t, w);
      await t.as(w.editor);
      const q = (over: Partial<InsightQuery>) => insight(t.rpc, { study: w.study, question: 'score', measure: 'mean', ...over });

      // Seven scores: 0 55 90 100 and 9 59 100, adding up to 413; the middle one is 59.
      const [overall] = (await q({})).rows;
      expect(overall).toMatchObject({ group: {}, n: 7, median: 59 });
      expect(overall && 'mean' in overall ? overall.mean : null).toBeCloseTo(413 / 7, 6);
      expect(insightRows('mean', (await q({})).rows)[0]).toMatchObject({ median: 59 });

      // By family: ugc 0 55 9 59 (middle 32), product 90 100 100 (middle 100).
      const byFamily = (await q({ by: ['field:family'] })).rows.map((row) => ('mean' in row ? [row.group['field:family'], row.n, row.mean, row.median] : null));
      expect(byFamily).toEqual([
        ['product', 3, 290 / 3, 100],
        ['ugc', 4, 30.75, 32],
      ]);

      // In tens: 0 and 9 under '0'; 55 and 59 under '50'; 90, 100 and 100 under '90'.
      const [spread] = (await q({ measure: 'distribution' })).rows;
      expect(spread).toEqual({ group: {}, n: 7, counts: { '0': 2, '50': 2, '90': 3 } });
      // A slider has no share, frequency or win rate.
      for (const measure of ['share', 'frequency', 'win_rate'] as const) expect(await codeOf(q({ measure }))).toBe('invalid');
      expect((await q({ measure: 'list' })).rows[0]?.n).toBe(7);
    }));

  it('gives a scale its median too', () =>
    inTx(async (t) => {
      const w = await world(t);
      const spec = { name: 'Beşlik', dataset: 'videos', slice: {}, form: { preset: 'rating' }, responses_per_task: 1 };
      const checked = validateSpec(spec);
      if (!checked.ok) throw new Error('core refused the spec');
      await t.as(w.editor);
      const study = await saveStudy(t.rpc, w.org, { spec, form: checked.form });
      await publishStudy(t.rpc, study);
      const tasks = await tasksOf(t, study);
      await t.as(w.r1);
      await deskQueue(t.rpc, study, { limit: 50 });
      const given = [5, 4, 2, 2];
      for (const [index, task] of tasks.entries()) await submitAnswers(t.rpc, task.id, { quality: given[index] as number });
      await t.as(w.editor);
      const [row] = (await insight(t.rpc, { study, question: 'quality', measure: 'mean' })).rows;
      expect(row).toMatchObject({ n: 4, mean: 3.25, median: 3 });
      expect((await insight(t.rpc, { study, question: 'quality', measure: 'distribution' })).rows[0]).toMatchObject({ counts: { '2': 2, '4': 1, '5': 1 } });
    }));
});
