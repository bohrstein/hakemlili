import { describe, expect, it } from 'vitest';
import { bestWorstScores, insightRows, meanRanks, parseForm, presetForm, validateAnswers, validateSpec, type FormDefinition, type InsightMeasure } from '@hakemli/core';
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

const VARIANTS = ['m1', 'm2', 'm3'];
/** Four cases of three variants: two of one family, two of another. */
const ITEMS = ['c1', 'c2', 'c3', 'c4'].flatMap((c) => VARIANTS.map((v) => ({ id: `${c}-${v}`, case: c, variant: v, output: [{ type: 'text', text: 'x' }], fields: { family: c < 'c3' ? 'ugc' : 'product' } })));

/** Slot a is m2, b is m3, c is m1. */
const spec = (preset: 'ranking' | 'best_worst') => ({ name: preset, dataset: 'shots', slice: {}, form: { preset }, pairing: { compare: ['m2', 'm3', 'm1'] }, responses_per_task: 3, seed: 'nov' });

type World = { org: string; editor: Person; r1: Person; r2: Person; r3: Person };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const [r1, r2, r3] = [await t.memberOf(org, 'r1@acme.test', 'viewer'), await t.memberOf(org, 'r2@acme.test', 'viewer'), await t.memberOf(org, 'r3@acme.test', 'viewer')];
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Shots', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Shots');
  const bytes = manifest(ITEMS);
  const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  return { org, editor, r1, r2, r3 };
}

function checked(input: Record<string, unknown>): FormDefinition {
  const result = validateSpec(input);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.form;
}

/** Publishes a study and gives each reviewer's answer to every task: `answerOf` says what, by reviewer and case. */
async function answered(t: Tx, w: World, preset: 'ranking' | 'best_worst', answerOf: (reviewer: string, kase: string) => string[] | null): Promise<{ study: string; tasks: { id: string; kase: string }[] }> {
  const input = spec(preset);
  const form = checked(input);
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: input, form });
  await publishStudy(t.rpc, study);
  await t.admin();
  const tasks = await t.rows<{ id: string; kase: string }>(
    `select t.id, i.case_key as kase from public.tasks t join public.task_items ti on ti.task_id = t.id and ti.slot = 0 join public.items i on i.id = ti.item_id where t.study_id = $1 order by i.case_key`,
    [study],
  );
  const question = form.questions[0]?.key as string;
  for (const [name, person] of [['r1', w.r1], ['r2', w.r2], ['r3', w.r3]] as const) {
    await t.as(person);
    await deskQueue(t.rpc, study, { limit: 50 });
    for (const task of tasks) {
      const answer = answerOf(name, task.kase);
      if (answer) await submitAnswers(t.rpc, task.id, { [question]: answer });
    }
  }
  return { study, tasks };
}

describe('a ranking and a best-worst form', () => {
  it('are checked by the database as core checks them', () =>
    inTx(async (t) => {
      await t.admin();
      const ranking = presetForm('ranking', { locale: 'tr' });
      const ends = presetForm('best_worst', { locale: 'tr' });
      const [order] = ranking.questions;
      const [pick] = ends.questions;
      const forms: unknown[] = [
        ranking,
        ends,
        presetForm('ranking', { locale: 'en', size: 8 }),
        presetForm('best_worst', { locale: 'en', size: 3 }),
        { ...ranking, questions: [{ ...order, options: [] }] },
        { ...ranking, questions: [{ ...order, bestLabel: 'x' }] },
        { ...ends, questions: [{ ...pick, bestLabel: undefined }] },
        { ...ends, questions: [{ ...pick, worstLabel: undefined }] },
        { ...ends, questions: [{ ...pick, bestLabel: ' ' }] },
        { ...ends, questions: [{ ...pick, worstLabel: 'x'.repeat(81) }] },
        { ...ends, questions: [{ ...pick, worstLabel: 7 }] },
        // Where there are no items to put in order, the two types mean nothing.
        { ...presetForm('binary', { locale: 'tr' }), questions: [order] },
        { ...presetForm('ab', { locale: 'tr' }), questions: [pick] },
        // A ranking with a comment after it.
        { ...ranking, questions: [order, { key: 'note', label: 'Not', type: 'text', required: false, maxLength: 200, multiline: true }] },
      ];
      for (const form of forms) {
        const db = await t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify(form)]);
        expect(db === null, JSON.stringify(form).slice(0, 160)).toBe(parseForm(form).ok);
      }
      // What is not built stays refused.
      expect(await t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify({ ...ranking, preset: 'mark' })])).toBe('preset');
      expect(await t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify({ ...ranking, questions: [{ ...order, type: 'mark' }] })])).toBe('questions');
    }));
});

describe('a ranking\'s and a best-worst\'s answer', () => {
  it('is checked by the database as core checks it, with the same reason', () =>
    inTx(async (t) => {
      await t.admin();
      const cases: [FormDefinition, unknown[]][] = [
        [
          presetForm('ranking', { locale: 'tr', size: 4 }),
          [['c', 'a', 'd', 'b'], ['a', 'b', 'c', 'd'], ['c', 'a', 'd'], ['c'], ['c', 'a', 'd', 'c'], ['a', 'b', 'c', 'e'], ['a', 'b', 'c', 'x'], ['a', 'b', 'c', 'ab'], 'cadb', ['c', 1, 'd', 'b'], [], null, { best: 'a' }, ['a', 'a', 'e']],
        ],
        [presetForm('ranking', { locale: 'tr', size: 3 }), [['b', 'c', 'a'], ['b', 'c', 'd'], ['b', 'c']]],
        [
          presetForm('best_worst', { locale: 'tr', size: 4 }),
          [['d', 'a'], ['a', 'd'], ['d'], ['d', 'a', 'b'], ['d', 'd'], ['d', 'e'], ['d', 'tie'], 'da', [1, 2], [], { best: 'd', worst: 'a' }, ['a', 'b', 'c', 'd', 'a']],
        ],
      ];
      for (const [form, answers] of cases) {
        const key = form.questions[0]?.key as string;
        for (const answer of answers) {
          const given = { [key]: answer };
          const core = validateAnswers(form, given);
          const db = await t.value<{ problem?: string; answers?: unknown }>(`select private.answers_check($1::jsonb, $2::jsonb)`, [JSON.stringify(form), JSON.stringify(given)]);
          expect(db.problem ?? null, `${form.preset} ${form.size} ${JSON.stringify(answer)}`).toBe(core.ok ? null : (core.problems[0]?.code ?? null));
          if (core.ok) expect(db.answers).toEqual(core.answers);
        }
      }
    }));
});

/** r1 ranks m1, m2, m3 everywhere; r2 ranks m2, m1, m3 on the first two cases and m3, m2, m1 after; r3 answers c1 only: m1, m3, m2. */
const RANKED = (reviewer: string, kase: string): string[] | null => {
  if (reviewer === 'r1') return ['c', 'a', 'b'];
  if (reviewer === 'r2') return kase < 'c3' ? ['a', 'c', 'b'] : ['b', 'a', 'c'];
  return kase === 'c1' ? ['c', 'b', 'a'] : null;
};

describe('a ranking', () => {
  it('is kept as a row per item with its place, and refused when it is not the whole set once', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study, tasks } = await answered(t, w, 'ranking', (reviewer, kase) => (reviewer === 'r1' && kase === 'c1' ? ['c', 'a', 'b'] : null));
      await t.admin();
      const rows = await t.rows<{ item: string; place: string; key: string | null }>(
        `select i.external_id as item, a.value_num::text as place, a.value_key as key from public.answers a join public.items i on i.id = a.item_id where a.study_id = $1 order by a.value_num`,
        [study],
      );
      // Slot c holds m1, a holds m2, b holds m3.
      expect(rows).toEqual([
        { item: 'c1-m1', place: '1', key: null },
        { item: 'c1-m2', place: '2', key: null },
        { item: 'c1-m3', place: '3', key: null },
      ]);
      await t.as(w.r2);
      const other = tasks[1]?.id as string;
      for (const wrong of [['a', 'b'], ['a', 'b', 'b'], ['a', 'b', 'd'], 'abc']) expect(await codeOf(submitAnswers(t.rpc, other, { order: wrong as never })), JSON.stringify(wrong)).toBe('invalid');
    }));

  it('is counted as each variant\'s places, and taken apart into the duels of every two variants', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await answered(t, w, 'ranking', RANKED);
      await t.as(w.editor);
      const q = (measure: InsightMeasure, by?: 'field:family') => insight(t.rpc, { study, question: 'order', measure, ...(by ? { by: [by] } : {}) });

      // Nine rankings. m1: first 5 (r1 four, r3 one), second 2 (r2 on c1, c2), third 2 (r2 on c3, c4).
      const ranks = await q('rank');
      expect(ranks.rows).toEqual([
        {
          group: {},
          n: 9,
          items: { m1: { '1': 5, '2': 2, '3': 2 }, m2: { '1': 2, '2': 6, '3': 1 }, m3: { '1': 2, '2': 1, '3': 6 } },
        },
      ]);
      const [row] = insightRows('rank', ranks.rows);
      expect(row?.value).toEqual({ m1: 15 / 9, m2: 17 / 9, m3: 22 / 9 });
      expect(meanRanks(row?.tallies ?? {}).map((r) => [r.variant, r.first])).toEqual([['m1', 5], ['m2', 2], ['m3', 2]]);

      expect((await q('rank', 'field:family')).rows).toEqual([
        { group: { 'field:family': 'product' }, n: 4, items: { m1: { '1': 2, '3': 2 }, m2: { '2': 4 }, m3: { '1': 2, '3': 2 } } },
        { group: { 'field:family': 'ugc' }, n: 5, items: { m1: { '1': 3, '2': 2 }, m2: { '1': 2, '2': 2, '3': 1 }, m3: { '2': 1, '3': 4 } } },
      ]);

      // The duels, `a` the variant of the lower slot (m2, m3, m1): m2 against m3 6 to 3 (r2 on c3 and c4, and r3, put m3
      // higher), m2 against m1 4 to 5, m3 against m1 2 to 7.
      const duels = await q('win_rate');
      expect(duels.rows).toEqual([
        {
          group: {},
          n: 9,
          pairs: [
            { a: 'm2', b: 'm1', a_wins: 4, b_wins: 5, ties: 0, both_bad: 0 },
            { a: 'm2', b: 'm3', a_wins: 6, b_wins: 3, ties: 0, both_bad: 0 },
            { a: 'm3', b: 'm1', a_wins: 2, b_wins: 7, ties: 0, both_bad: 0 },
          ],
        },
      ]);
      expect(insightRows('win_rate', duels.rows, { seed: 's' })[0]?.ranking?.map((r) => r.variant)).toEqual(['m1', 'm2', 'm3']);

      const list = await q('list');
      const entries = (list.rows[0] as { entries: { variants: string[]; value: unknown }[] }).entries;
      expect(entries).toHaveLength(9);
      expect(entries[0]).toMatchObject({ variants: ['m2', 'm3', 'm1'] });
      expect(entries.map((entry) => JSON.stringify(entry.value))).toContain('["c","b","a"]');

      // A ranking has no share, mean or best-worst, and its variants are not a way to break it down.
      for (const measure of ['share', 'distribution', 'mean', 'frequency', 'best_worst'] as const) expect(await codeOf(q(measure)), measure).toBe('invalid');
      expect(await codeOf(insight(t.rpc, { study, question: 'order', measure: 'rank', by: ['variant'] }))).toBe('invalid');
      await t.admin();
      const stranger = await t.memberOf(await t.org('other'), 'stranger@other.test', 'owner');
      await t.as(stranger);
      expect(await codeOf(q('rank'))).toBe('forbidden');
    }));
});

/** r1: best m1, worst m3 everywhere; r2: best m2 and worst m3 on the first two cases, best m3 and worst m1 after; r3 on c1: best m1, worst m2. */
const ENDS = (reviewer: string, kase: string): string[] | null => {
  if (reviewer === 'r1') return ['c', 'b'];
  if (reviewer === 'r2') return kase < 'c3' ? ['a', 'b'] : ['b', 'c'];
  return kase === 'c1' ? ['c', 'a'] : null;
};

describe('a best-worst', () => {
  it('is kept as two rows, the best and the worst, each against its item', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study, tasks } = await answered(t, w, 'best_worst', (reviewer, kase) => (reviewer === 'r1' && kase === 'c2' ? ['c', 'b'] : null));
      await t.admin();
      const rows = await t.rows<{ item: string; key: string; num: string | null }>(
        `select i.external_id as item, a.value_key as key, a.value_num::text as num from public.answers a join public.items i on i.id = a.item_id where a.study_id = $1 order by a.value_key`,
        [study],
      );
      expect(rows).toEqual([
        { item: 'c2-m1', key: 'best', num: null },
        { item: 'c2-m3', key: 'worst', num: null },
      ]);
      await t.as(w.r2);
      const other = tasks[0]?.id as string;
      for (const wrong of [['a'], ['a', 'a'], ['a', 'b', 'c'], ['a', 'd']]) expect(await codeOf(submitAnswers(t.rpc, other, { ends: wrong })), JSON.stringify(wrong)).toBe('invalid');
    }));

  it('is counted as each variant\'s times best and worst, which core turns into the score', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await answered(t, w, 'best_worst', ENDS);
      await t.as(w.editor);
      const q = (measure: InsightMeasure, by?: 'field:family') => insight(t.rpc, { study, question: 'ends', measure, ...(by ? { by: [by] } : {}) });

      const tally = await q('best_worst');
      // Nine answers. m1: best 5 (r1 four, r3 one), worst 2 (r2 on c3, c4). m2: best 2, worst 1. m3: best 2, worst 6.
      expect(tally.rows).toEqual([{ group: {}, n: 9, items: { m1: { best: 5, worst: 2 }, m2: { best: 2, worst: 1 }, m3: { best: 2, worst: 6 } } }]);
      const [row] = insightRows('best_worst', tally.rows);
      expect(row?.value).toEqual({ m1: 3 / 9, m2: 1 / 9, m3: -4 / 9 });
      expect(bestWorstScores(row?.tallies ?? {}, 9)[0]).toMatchObject({ variant: 'm1', best: 5, worst: 2 });

      expect((await q('best_worst', 'field:family')).rows).toEqual([
        { group: { 'field:family': 'product' }, n: 4, items: { m1: { best: 2, worst: 2 }, m3: { best: 2, worst: 2 } } },
        { group: { 'field:family': 'ugc' }, n: 5, items: { m1: { best: 3 }, m2: { best: 2, worst: 1 }, m3: { worst: 4 } } },
      ]);
      expect((await q('list')).rows[0]?.n).toBe(9);
      for (const measure of ['share', 'win_rate', 'rank', 'mean'] as const) expect(await codeOf(q(measure)), measure).toBe('invalid');
    }));
});

describe('two questions about the same items', () => {
  it('are counted apart: a ranking\'s places hold none of a best-worst\'s ends, nor the other way round', () =>
    inTx(async (t) => {
      const w = await world(t);
      const input = spec('ranking');
      const ranking = checked(input);
      // The database takes any well-formed form: here a ranking, a best-worst after it, and a second ranking.
      const form = { ...ranking, questions: [...ranking.questions, presetForm('best_worst', { locale: 'tr', size: 3 }).questions[0], { ...ranking.questions[0], key: 'again' }] } as FormDefinition;
      await t.as(w.editor);
      const study = await saveStudy(t.rpc, w.org, { spec: input, form });
      await publishStudy(t.rpc, study);
      await t.as(w.r1);
      const [task] = await deskQueue(t.rpc, study, { limit: 1 });
      // Slot c is m1: first in the ranking, the worst of the two ends, and last in the second ranking.
      await submitAnswers(t.rpc, task?.task as string, { order: ['c', 'a', 'b'], ends: ['a', 'c'], again: ['b', 'a', 'c'] });
      await t.as(w.editor);
      expect((await insight(t.rpc, { study, question: 'order', measure: 'rank' })).rows).toEqual([{ group: {}, n: 1, items: { m1: { '1': 1 }, m2: { '2': 1 }, m3: { '3': 1 } } }]);
      expect((await insight(t.rpc, { study, question: 'ends', measure: 'best_worst' })).rows).toEqual([{ group: {}, n: 1, items: { m1: { worst: 1 }, m2: { best: 1 } } }]);
      const duels = (pairs: [string, string, number, number][]) => [{ group: {}, n: 1, pairs: pairs.map(([a, b, a_wins, b_wins]) => ({ a, b, a_wins, b_wins, ties: 0, both_bad: 0 })) }];
      expect((await insight(t.rpc, { study, question: 'order', measure: 'win_rate' })).rows).toEqual(duels([['m2', 'm1', 0, 1], ['m2', 'm3', 1, 0], ['m3', 'm1', 0, 1]]));
      expect((await insight(t.rpc, { study, question: 'again', measure: 'win_rate' })).rows).toEqual(duels([['m2', 'm1', 1, 0], ['m2', 'm3', 0, 1], ['m3', 'm1', 1, 0]]));
      expect((await insight(t.rpc, { study, question: 'again', measure: 'rank' })).rows).toEqual([{ group: {}, n: 1, items: { m1: { '3': 1 }, m2: { '2': 1 }, m3: { '1': 1 } } }]);
      expect(await codeOf(insight(t.rpc, { study, question: 'ends', measure: 'rank' }))).toBe('invalid');
    }));
});

describe('the other questions', () => {
  it('still have no ranking: a choice refuses the two new measures', () =>
    inTx(async (t) => {
      const w = await world(t);
      const input = { name: 'Seç', dataset: 'shots', slice: {}, form: { preset: 'best_of_n' }, pairing: { compare: ['m2', 'm3', 'm1'] }, responses_per_task: 1 };
      await t.as(w.editor);
      const study = await saveStudy(t.rpc, w.org, { spec: input, form: checked(input) });
      await publishStudy(t.rpc, study);
      for (const measure of ['rank', 'best_worst', 'win_rate'] as const) expect(await codeOf(insight(t.rpc, { study, question: 'best', measure })), measure).toBe('invalid');
    }));
});
