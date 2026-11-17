import { describe, expect, it } from 'vitest';
import { insightRows, parseForm, presetForm, scoreLines, validateAnswers, validateSpec, type FormDefinition } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { insight } from '../../src/insights';
import { DbError } from '../../src/rpc';
import { previewStudy, publishStudy, saveStudy, validateStudy } from '../../src/studies';
import { inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const codeOf = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

const VARIANTS = ['orig', 'm1', 'm2'];
/** Four cases: the original recording and two models, each with the original pinned as its reference input. c4's m2 has no reference. */
const ITEMS = ['c1', 'c2', 'c3', 'c4'].flatMap((c) =>
  VARIANTS.map((v) => ({
    id: `${c}-${v}`,
    case: c,
    variant: v,
    // Neutral text: an output that named its variant would leak it on the desk.
    output: [{ type: 'text', text: `${c} take ${VARIANTS.indexOf(v) * 7 + 3}` }],
    ...(c === 'c4' && v === 'm2' ? {} : { inputs: [{ role: 'reference', type: 'text', text: `${c} source` }] }),
    fields: { family: c < 'c3' ? 'ugc' : 'product', tags: c === 'c1' ? ['short', 'calm'] : c === 'c2' ? ['short'] : ['calm'] },
  })),
);

/** Slot a is m1, b is orig, c is m2. */
const SPEC = { name: 'Ses', dataset: 'tts', slice: {}, form: { preset: 'multi_ref' }, pairing: { compare: ['m1', 'orig', 'm2'], hidden_reference: 'orig' }, responses_per_task: 3, seed: 'nov' };

type World = { org: string; editor: Person; r1: Person; r2: Person; r3: Person };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const [r1, r2, r3] = [await t.memberOf(org, 'r1@acme.test', 'viewer'), await t.memberOf(org, 'r2@acme.test', 'viewer'), await t.memberOf(org, 'r3@acme.test', 'viewer')];
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'TTS', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'TTS');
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

async function publish(t: Tx, w: World, input: Record<string, unknown> = SPEC): Promise<{ study: string; tasks: { id: string; kase: string }[] }> {
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: input, form: checked(input) });
  await publishStudy(t.rpc, study);
  await t.admin();
  const tasks = await t.rows<{ id: string; kase: string }>(
    `select t.id, i.case_key as kase from public.tasks t join public.task_items ti on ti.task_id = t.id and ti.slot = 0 join public.items i on i.id = ti.item_id where t.study_id = $1 order by i.case_key`,
    [study],
  );
  return { study, tasks };
}

describe('a score per item', () => {
  it('is a form the database checks as core does', () =>
    inTx(async (t) => {
      await t.admin();
      const form = presetForm('multi_ref', { locale: 'tr' });
      const [scores] = form.questions;
      const forms: unknown[] = [
        form,
        presetForm('multi_ref', { locale: 'en', size: 8 }),
        { ...form, questions: [{ ...scores, max: 10 }] },
        { ...form, questions: [{ ...scores, min: 1 }] },
        { ...form, questions: [{ ...scores, options: [] }] },
        { ...form, questions: [{ ...scores, minLabel: ' ' }] },
        { ...form, questions: [{ ...scores, minLabel: undefined, maxLabel: undefined }] },
        // One item, or two, has nothing to score one by one.
        { ...presetForm('slider', { locale: 'tr' }), questions: [scores] },
        { ...presetForm('ab', { locale: 'tr' }), questions: [scores] },
      ];
      for (const candidate of forms) {
        const db = await t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify(candidate)]);
        expect(db === null, JSON.stringify(candidate).slice(0, 160)).toBe(parseForm(candidate).ok);
      }
      expect(await t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify({ ...form, preset: 'mark' })])).toBe('preset');
    }));

  it('is an answer the database checks as core does, with the same reason, and an empty object is no answer anywhere', () =>
    inTx(async (t) => {
      await t.admin();
      const three = presetForm('multi_ref', { locale: 'tr', size: 3 });
      const given: unknown[] = [
        { a: 80, b: 100, c: 0 },
        { c: 5, a: 6, b: 7 },
        { a: 80, b: 100 },
        { a: 80, b: 100, c: 0, d: 1 },
        { a: 80, b: 100, x: 0 },
        { a: 80, b: 101, c: 0 },
        { a: -1, b: 100, c: 0 },
        { a: 80.5, b: 100, c: 0 },
        { a: '80', b: 100, c: 0 },
        { a: null, b: 100, c: 0 },
        { aa: 1, b: 2, c: 3 },
        [80, 100, 0],
        50,
        {},
        null,
      ];
      for (const scores of given) {
        const answers = { scores };
        const core = validateAnswers(three, answers);
        const db = await t.value<{ problem?: string; answers?: unknown }>(`select private.answers_check($1::jsonb, $2::jsonb)`, [JSON.stringify(three), JSON.stringify(answers)]);
        expect(db.problem ?? null, JSON.stringify(scores)).toBe(core.ok ? null : (core.problems[0]?.code ?? null));
        if (core.ok) expect(db.answers).toEqual(core.answers);
      }
      // An empty object says nothing, in any question: a choice left as {} is a required one unanswered.
      const binary = presetForm('binary', { locale: 'tr' });
      const verdict = { verdict: {} };
      expect(validateAnswers(binary, verdict)).toEqual({ ok: false, problems: [{ question: 'verdict', code: 'required' }] });
      expect(await t.value(`select private.answers_check($1::jsonb, $2::jsonb)`, [JSON.stringify(binary), JSON.stringify(verdict)])).toEqual({ problem: 'required' });
    }));
});

describe('a hidden reference', () => {
  it('is one of the compared variants of a set whose items are each scored', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const answer = await validateStudy(t.rpc, w.org, SPEC, checked(SPEC));
      if (!answer.ok) throw new Error('refused');
      // c4 has an m2 without its reference: left out.
      expect(answer).toMatchObject({ items: 12, tasks: 3, report: { noReference: 1 } });
      const ranking = { ...SPEC, form: { preset: 'ranking' } };
      const named = (pairing: Record<string, unknown>) => ({ ...SPEC, pairing });
      for (const [spec, form] of [
        [named({ compare: ['m1', 'orig', 'm2'], hidden_reference: 'm3' }), checked(SPEC)],
        [named({ compare: ['m1', 'orig', 'm2'], hidden_reference: 7 }), checked(SPEC)],
        [named({ all_pairs: true, hidden_reference: 'orig' }), checked(SPEC)],
        [ranking, checked({ ...ranking, pairing: { compare: ['m1', 'orig', 'm2'] } })],
      ] as const) {
        expect(await codeOf(validateStudy(t.rpc, w.org, spec, form)), JSON.stringify(spec.pairing)).toBe('invalid');
        expect(await codeOf(saveStudy(t.rpc, w.org, { spec, form })), JSON.stringify(spec.pairing)).toBe('invalid');
      }
      // Without one, a scored set is a study too.
      const plain = { ...SPEC, pairing: { compare: ['m1', 'orig', 'm2'] } };
      expect((await validateStudy(t.rpc, w.org, plain, checked(plain))).ok).toBe(true);
    }));

  it('stands among the items on the desk like any other, with the reference pinned beside them', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const preview = await previewStudy(t.rpc, w.org, SPEC, checked(SPEC), 3);
      if (!preview.ok) throw new Error('no preview');
      expect(preview.tasks[0]).toMatchObject({ layout: 'set', items: [{ slot: 'a' }, { slot: 'b' }, { slot: 'c' }], reference: { role: 'reference' } });
      const { study } = await publish(t, w);
      await t.as(w.r1);
      const queue = await deskQueue(t.rpc, study, { limit: 50 });
      expect(queue).toHaveLength(3);
      expect(queue[0]?.reference).toMatchObject({ modality: 'text', role: 'reference' });
      expect(queue[0]?.reference?.text).toMatch(/^c\d source$/);
      for (const leak of ['orig', 'm1', 'm2', 'hidden']) expect(JSON.stringify(queue), leak).not.toContain(leak);
    }));
});

/** r1 and r2 answer every case; r3 only c1. Slot a is m1, b is orig, c is m2. */
const SCORES: Record<string, Record<string, Record<string, number> | undefined>> = {
  r1: { c1: { a: 60, b: 100, c: 40 }, c2: { a: 70, b: 95, c: 30 }, c3: { a: 50, b: 80, c: 50 } },
  r2: { c1: { a: 40, b: 90, c: 20 }, c2: { a: 80, b: 100, c: 60 }, c3: { a: 30, b: 70, c: 10 } },
  r3: { c1: { a: 90, b: 100, c: 0 } },
};

async function scored(t: Tx, w: World) {
  const { study, tasks } = await publish(t, w);
  for (const [name, person] of [['r1', w.r1], ['r2', w.r2], ['r3', w.r3]] as const) {
    await t.as(person);
    await deskQueue(t.rpc, study, { limit: 50 });
    for (const task of tasks) {
      const scores = SCORES[name]?.[task.kase];
      if (scores) await submitAnswers(t.rpc, task.id, { scores });
    }
  }
  return { study, tasks };
}

describe('a score per item on the desk', () => {
  it('is kept as a row per item with its score, and refused unless every item has one', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study, tasks } = await scored(t, w);
      await t.admin();
      const rows = await t.rows<{ item: string; score: string; key: string | null }>(
        `select i.external_id as item, a.value_num::text as score, a.value_key as key from public.answers a join public.items i on i.id = a.item_id
         join public.responses r on r.id = a.response_id join auth.users u on u.id = r.user_id
         where a.study_id = $1 and u.email = 'r3@acme.test' order by i.external_id`,
        [study],
      );
      expect(rows).toEqual([
        { item: 'c1-m1', score: '90', key: null },
        { item: 'c1-m2', score: '0', key: null },
        { item: 'c1-orig', score: '100', key: null },
      ]);
      await t.as(w.r3);
      const left = tasks[1]?.id as string;
      for (const wrong of [{ a: 1, b: 2 }, { a: 1, b: 2, c: 101 }, { a: 1, b: 2, c: 3, d: 4 }, [1, 2, 3]]) expect(await codeOf(submitAnswers(t.rpc, left, { scores: wrong as never })), JSON.stringify(wrong)).toBe('invalid');
    }));
});

describe('a score per item\'s results', () => {
  it('are each variant\'s scores, and every other variant against the hidden reference in the same answers', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await scored(t, w);
      await t.as(w.editor);
      const { rows } = await insight(t.rpc, { study, question: 'scores', measure: 'scores' });
      // Seven answers. orig: 100 95 80 90 100 70 100; m1: 60 70 50 40 80 30 90; m2: 40 30 50 20 60 10 0.
      expect(rows).toHaveLength(1);
      const [row] = rows as unknown as [{ n: number; scores: Record<string, { n: number; mean: number; median: number }>; reference: string; against: Record<string, { n: number; mean: number }>; reference_high: number }];
      expect(row.n).toBe(7);
      expect(row.reference).toBe('orig');
      expect(row.scores.orig).toMatchObject({ n: 7, median: 95 });
      expect(row.scores.orig?.mean).toBeCloseTo(635 / 7, 9);
      expect(row.scores.m1).toMatchObject({ n: 7, median: 60 });
      expect(row.scores.m1?.mean).toBeCloseTo(420 / 7, 9);
      expect(row.scores.m2?.mean).toBeCloseTo(210 / 7, 9);
      // m1 less orig per answer: -40 -25 -30 -50 -20 -40 -10.
      expect(row.against.m1).toMatchObject({ n: 7 });
      expect(row.against.m1?.mean).toBeCloseTo(-215 / 7, 9);
      expect(row.against.m2?.mean).toBeCloseTo(-425 / 7, 9);
      expect(row.against.orig).toBeUndefined();
      // The hidden reference was given 90 or more in five answers of seven.
      expect(row.reference_high).toBe(5);
      const [made] = insightRows('scores', rows);
      expect(scoreLines(made).map((line) => [line.variant, line.reference])).toEqual([['orig', true], ['m1', false], ['m2', false]]);

      const byFamily = (await insight(t.rpc, { study, question: 'scores', measure: 'scores', by: ['field:family'] })).rows as unknown as { group: Record<string, string>; n: number; scores: Record<string, { mean: number }>; reference_high: number }[];
      expect(byFamily.map((g) => [g.group['field:family'], g.n, g.scores.orig?.mean, g.reference_high])).toEqual([
        ['product', 2, 75, 0],
        ['ugc', 5, 97, 5],
      ]);
      // A list field puts an answer in a group per element; the gap is read in each group from that group's rows only.
      const byTag = (await insight(t.rpc, { study, question: 'scores', measure: 'scores', by: ['field:tags'] })).rows as unknown as { group: Record<string, string>; n: number; against: Record<string, { n: number; mean: number }> }[];
      // c1 is short and calm (three answers), c2 short (two), c3 calm (two).
      expect(byTag.map((g) => [g.group['field:tags'], g.n, g.against.m1?.n])).toEqual([
        ['calm', 5, 5],
        ['short', 5, 5],
      ]);
      // short: m1 less orig on c1 (-40 -50 -10) and c2 (-25 -20).
      expect(byTag[1]?.against.m1?.mean).toBeCloseTo(-145 / 5, 9);
      expect((await insight(t.rpc, { study, question: 'scores', measure: 'list' })).rows[0]?.n).toBe(7);
      for (const measure of ['mean', 'distribution', 'share', 'rank', 'best_worst', 'win_rate'] as const) expect(await codeOf(insight(t.rpc, { study, question: 'scores', measure })), measure).toBe('invalid');
      expect(await codeOf(insight(t.rpc, { study, question: 'scores', measure: 'scores', by: ['variant'] }))).toBe('invalid');
    }));

  it('belong to a score per item only', () =>
    inTx(async (t) => {
      const w = await world(t);
      const form = checked(SPEC);
      // The database takes any well-formed form: here the scores and a comment after them.
      const withNote = { ...form, questions: [...form.questions, { key: 'note', label: 'Not', type: 'text', required: false, maxLength: 200, multiline: true }] } as FormDefinition;
      await t.as(w.editor);
      const study = await saveStudy(t.rpc, w.org, { spec: SPEC, form: withNote });
      await publishStudy(t.rpc, study);
      expect(await codeOf(insight(t.rpc, { study, question: 'note', measure: 'scores' }))).toBe('invalid');
      expect(await codeOf(insight(t.rpc, { study, question: 'scores', measure: 'scores' }))).toBeNull();
    }));

  it('have no reference to read against when the study names none', () =>
    inTx(async (t) => {
      const w = await world(t);
      const plain = { ...SPEC, pairing: { compare: ['m1', 'orig', 'm2'] } };
      const { study, tasks } = await publish(t, w, plain);
      await t.as(w.r1);
      await deskQueue(t.rpc, study, { limit: 50 });
      await submitAnswers(t.rpc, tasks[0]?.id as string, { scores: { a: 10, b: 20, c: 30 } });
      await t.as(w.editor);
      expect((await insight(t.rpc, { study, question: 'scores', measure: 'scores' })).rows).toEqual([
        { group: {}, n: 1, scores: { m1: { n: 1, mean: 10, sd: null, median: 10 }, orig: { n: 1, mean: 20, sd: null, median: 20 }, m2: { n: 1, mean: 30, sd: null, median: 30 } }, reference: null, against: {}, reference_high: null },
      ]);
    }));
});
