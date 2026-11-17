import { describe, expect, it } from 'vitest';
import { insightRows, validateSpec, type Answers, type InsightQuery } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { insight } from '../../src/insights';
import { DbError } from '../../src/rpc';
import { publishStudy, saveStudy } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const text = (value: string) => [{ type: 'text', text: value }];

/** Six single items and three cases of a pair, with a scalar field, a list field and two imports. */
const SINGLE = [
  { id: 's-1', variant: 'model-a', output: text('1'), fields: { kind: 'single', family: 'ugc', tags: ['el', 'yüz'] } },
  { id: 's-2', variant: 'model-b', output: text('2'), fields: { kind: 'single', family: 'ugc', tags: ['el'] } },
  { id: 's-3', variant: 'model-a', output: text('3'), fields: { kind: 'single', family: 'product', tags: [] } },
  { id: 's-4', variant: 'model-b', output: text('4'), fields: { kind: 'single', tags: ['yüz'] } },
];
const LATER = [
  { id: 's-5', variant: 'model-a', output: text('5'), fields: { kind: 'single', family: 'product' } },
  { id: 's-6', variant: 'model-b', output: text('6'), fields: { kind: 'single', family: 'ugc' } },
];
const PAIRS = ['ugc', 'ugc', 'product'].flatMap((family, c) =>
  ['model-a', 'model-b'].map((variant) => ({ id: `p-${c + 1}-${variant.slice(-1)}`, case: `c-${c + 1}`, variant, output: text(`${c}${variant}`), fields: { kind: 'pair', family } })),
);

type World = { org: string; editor: Person; r1: Person; r2: Person; r3: Person; dataset: string };

async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const r1 = await t.memberOf(org, `r1@${slug}.test`, 'viewer');
  const r2 = await t.memberOf(org, `r2@${slug}.test`, 'viewer');
  const r3 = await t.memberOf(org, `r3@${slug}.test`, 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Videos');
  for (const [label, list] of [['Kasım', [...SINGLE, ...PAIRS]], ['Aralık', LATER]] as const) {
    const bytes = manifest([...list]);
    const id = await beginImport(t.rpc, dataset, { label, source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
    await runImport(t.rpc, id, read(bytes));
  }
  return { org, editor, r1, r2, r3, dataset };
}

async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<string> {
  // The spec as written goes to the database, with the form as core resolved it.
  const written = { name: `Çalışma ${Math.random().toString(36).slice(2, 7)}`, dataset: 'videos', ...spec };
  const checked = validateSpec(written);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: written, form: checked.form });
  await publishStudy(t.rpc, study);
  return study;
}

/** A reviewer answers the study's tasks: `answer` gets the task's item ids in slot order, null leaves it. */
async function answer(t: Tx, study: string, person: Person, answerFor: (ids: string[]) => Answers | null) {
  await t.as(person);
  await deskQueue(t.rpc, study, { limit: 50 });
  await t.admin();
  const tasks = await t.rows<{ id: string; ids: string[] }>(
    `select t.id, array_agg(i.external_id order by ti.slot) as ids from public.tasks t join public.task_items ti on ti.task_id = t.id
     join public.items i on i.id = ti.item_id where t.study_id = $1 group by t.id`,
    [study],
  );
  await t.as(person);
  for (const task of tasks) {
    const given = answerFor(task.ids);
    if (given) await submitAnswers(t.rpc, task.id, given);
  }
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

/** What the rating study's two reviewers gave each item (s-4 is left by r2). */
const RATINGS: Record<string, Record<string, number>> = {
  r1: { 's-1': 5, 's-2': 4, 's-3': 2, 's-4': 3, 's-5': 1, 's-6': 5 },
  r2: { 's-1': 4, 's-2': 4, 's-3': 3, 's-5': 2, 's-6': 4 },
};

describe('the insight query', () => {
  it('answers a scale\'s mean and distribution with no, one and two dimensions, and with filters', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, { slice: { where: { kind: 'single' } }, form: { preset: 'rating' }, responses_per_task: 2 });
      for (const [name, person] of [['r1', w.r1], ['r2', w.r2]] as const) {
        await answer(t, study, person, ([id]) => (RATINGS[name]?.[id as string] === undefined ? null : { quality: RATINGS[name]?.[id as string] as number }));
      }
      await t.as(w.editor);
      const q = (over: Partial<InsightQuery>) => insight(t.rpc, { study, question: 'quality', measure: 'mean', ...over });
      const means = async (over: Partial<InsightQuery>) => (await q(over)).rows.map((row) => ('mean' in row ? [row.group, row.n, Number(row.mean?.toFixed(4))] : null));

      // Eleven ratings: 5 4 2 3 1 5 and 4 4 3 2 4, adding up to 37.
      expect(await means({})).toEqual([[{}, 11, Number((37 / 11).toFixed(4))]]);
      // By family: ugc 5 4 5 4 4 4; product 2 1 3 2; s-4 has none.
      expect(await means({ by: ['field:family'] })).toEqual([
        [{ 'field:family': 'product' }, 4, 2],
        [{ 'field:family': 'ugc' }, 6, Number((26 / 6).toFixed(4))],
        [{ 'field:family': null }, 1, 3],
      ]);
      expect(await means({ by: ['field:family', 'reviewer'] })).toEqual([
        [{ 'field:family': 'product', reviewer: 'r1@acme.test' }, 2, 1.5],
        [{ 'field:family': 'product', reviewer: 'r2@acme.test' }, 2, 2.5],
        [{ 'field:family': 'ugc', reviewer: 'r1@acme.test' }, 3, Number((14 / 3).toFixed(4))],
        [{ 'field:family': 'ugc', reviewer: 'r2@acme.test' }, 3, 4],
        [{ 'field:family': null, reviewer: 'r1@acme.test' }, 1, 3],
      ]);
      // A list field counts once for each element; an item without one falls under null.
      expect(await means({ by: ['field:tags'] })).toEqual([
        [{ 'field:tags': 'el' }, 4, 4.25],
        [{ 'field:tags': 'yüz' }, 3, 4],
        [{ 'field:tags': null }, 6, Number((17 / 6).toFixed(4))],
      ]);
      expect(await means({ by: ['import'] })).toEqual([
        [{ import: 'Aralık' }, 4, 3],
        [{ import: 'Kasım' }, 7, Number((25 / 7).toFixed(4))],
      ]);
      expect(await means({ filters: { variant: ['model-a'] } })).toEqual([[{}, 6, Number((17 / 6).toFixed(4))]]);
      expect(await means({ by: ['variant'], filters: { 'field:family': [null] } })).toEqual([[{ variant: 'model-b' }, 1, 3]]);

      const distribution = await q({ measure: 'distribution' });
      expect(distribution.rows).toEqual([{ group: {}, n: 11, counts: { '1': 1, '2': 2, '3': 2, '4': 4, '5': 2 } }]);
      // Core turns the counts into the page's numbers.
      const [row] = insightRows('mean', (await q({})).rows);
      expect(row?.value).toBeCloseTo(37 / 11, 10);
      expect(row?.low).toBeLessThan(37 / 11);
    }));

  it('answers a choice\'s share, a multi\'s frequency and a text\'s list, the reviewer named', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, {
        slice: { ids: ['s-1', 's-2', 's-3', 's-4'] },
        // The verdict may be left out: a response with only a note counts for a label's frequency, not for the share.
        form: { preset: 'binary', questions: [{ required: false }, { type: 'multi', key: 'tags', label: 'Etiketler' }, { type: 'text', key: 'note', label: 'Not' }] },
        responses_per_task: 3,
      });
      const given: Record<string, Record<string, Answers>> = {
        r1: { 's-1': { verdict: 'good', tags: ['ışık'], note: 'net' }, 's-2': { verdict: 'good' }, 's-3': { verdict: 'bad', tags: ['ışık', 'gürültü'] }, 's-4': { verdict: 'good' } },
        r2: { 's-1': { verdict: 'good' }, 's-2': { verdict: 'bad', tags: ['gürültü'] }, 's-3': { verdict: 'bad' } },
        r3: { 's-1': { verdict: 'bad', note: 'bulanık' }, 's-2': { note: 'kısa' } },
      };
      for (const [name, person] of [['r1', w.r1], ['r2', w.r2], ['r3', w.r3]] as const) {
        await answer(t, study, person, ([id]) => given[name]?.[id as string] ?? null);
      }
      await t.as(w.r3);
      const q = (over: Partial<InsightQuery>) => insight(t.rpc, { study, question: 'verdict', measure: 'share', ...over });
      expect((await q({})).rows).toEqual([{ group: {}, n: 8, counts: { good: 4, bad: 4 } }]);
      expect((await q({ by: ['reviewer'] })).rows).toEqual([
        { group: { reviewer: 'r1@acme.test' }, n: 4, counts: { good: 3, bad: 1 } },
        { group: { reviewer: 'r2@acme.test' }, n: 3, counts: { good: 1, bad: 2 } },
        { group: { reviewer: 'r3@acme.test' }, n: 1, counts: { bad: 1 } },
      ]);
      // A single item's variant is a way to break it down.
      expect((await q({ by: ['variant'] })).rows).toEqual([
        { group: { variant: 'model-a' }, n: 5, counts: { good: 2, bad: 3 } },
        { group: { variant: 'model-b' }, n: 3, counts: { good: 2, bad: 1 } },
      ]);
      // A label's frequency is out of every response, tagged or not.
      expect((await q({ question: 'tags', measure: 'frequency' })).rows).toEqual([{ group: {}, n: 9, counts: { ışık: 2, gürültü: 2 } }]);
      const notes = (await q({ question: 'note', measure: 'list' })).rows[0];
      const entries = notes && 'entries' in notes ? notes.entries : [];
      expect(entries.map((e) => [e.items, e.value, e.reviewer]).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))).toEqual([
        [['s-1'], 'bulanık', 'r3@acme.test'],
        [['s-1'], 'net', 'r1@acme.test'],
        [['s-2'], 'kısa', 'r3@acme.test'],
      ]);
      expect(notes?.n).toBe(3);
      // Each entry brings what the page needs to open its item: the variant and the first output.
      expect(entries.find((e) => e.value === 'kısa')).toMatchObject({ variants: ['model-b'], outputs: [{ modality: 'text', text: '2' }] });
      // In the study's order of tasks, then by reviewer.
      await t.admin();
      const seq = new Map((await t.rows<{ id: string; seq: number }>(`select id, seq from public.tasks where study_id = $1`, [study])).map((r) => [r.id, r.seq]));
      const order = entries.map((e) => [seq.get(e.task) as number, e.reviewer as string] as const);
      expect(order).toEqual([...order].sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1])));
    }));

  it('answers a pair\'s win rate overall and by a field, never by variant', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, { slice: { where: { kind: 'pair' } }, form: { preset: 'ab_tie' }, pairing: { compare: ['model-a', 'model-b'] }, responses_per_task: 2 });
      const given: Record<string, Record<string, string>> = { r1: { 'c-1': 'a', 'c-2': 'a', 'c-3': 'tie' }, r2: { 'c-1': 'b', 'c-2': 'a', 'c-3': 'both_bad' } };
      for (const [name, person] of [['r1', w.r1], ['r2', w.r2]] as const) {
        await answer(t, study, person, ([first]) => ({ better: given[name]?.[`c-${(first as string).split('-')[1]}`] as string }));
      }
      await t.as(w.editor);
      const q = (over: Partial<InsightQuery>) => insight(t.rpc, { study, question: 'better', measure: 'win_rate', ...over });
      const overall = await q({});
      expect(overall.rows).toEqual([{ group: {}, n: 6, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 3, b_wins: 1, ties: 1, both_bad: 1 }] }]);
      expect((await q({ by: ['field:family'] })).rows).toEqual([
        { group: { 'field:family': 'product' }, n: 2, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 0, b_wins: 0, ties: 1, both_bad: 1 }] },
        { group: { 'field:family': 'ugc' }, n: 4, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 3, b_wins: 1, ties: 0, both_bad: 0 }] },
      ]);
      // model-a: 3 wins and 2 draws of 6 points, 4 of 6.
      const [row] = insightRows('win_rate', overall.rows, { seed: study });
      expect(row?.value).toEqual({ 'model-a': 4 / 6, 'model-b': 2 / 6 });
      expect(await codeOf(q({ by: ['variant'] }))).toBe('invalid');
      expect(await codeOf(q({ filters: { variant: ['model-a'] } }))).toBe('invalid');
      expect((await q({ measure: 'share' })).rows).toEqual([{ group: {}, n: 6, counts: { a: 3, b: 1, tie: 1, both_bad: 1 } }]);
    }));

  it('gives a member of another organization nothing, a visitor not even the function, and refuses a query that does not fit', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, { slice: { where: { kind: 'single' } }, form: { preset: 'rating' } });
      const b = await world(t, 'globex');
      await t.as(b.r1);
      expect(await codeOf(insight(t.rpc, { study, question: 'quality', measure: 'mean' }))).toBe('forbidden');
      await t.anon();
      expect(await t.errorOf(`select public.console_insight($1)`, [JSON.stringify({ study, question: 'quality', measure: 'mean' })])).toBe(DENIED);
      await t.as(w.r1);
      for (const bad of [
        { study, question: 'quality', measure: 'share' },
        { study, question: 'nope', measure: 'mean' },
        { study, question: 'quality', measure: 'mean', by: ['variant', 'import', 'reviewer'] },
        { study, question: 'quality', measure: 'mean', by: ['case'] },
        { study, question: 'quality', measure: 'mean', filters: { variant: 'model-a' } },
        { study, question: 'quality', measure: 'mean', colour: 'red' },
        { study: 'nope', question: 'quality', measure: 'mean' },
      ]) {
        expect(await codeOf(insight(t.rpc, bad as InsightQuery)), JSON.stringify(bad)).toBe('invalid');
      }
      // A study with no answers yet: a row with nothing behind it.
      expect((await insight(t.rpc, { study, question: 'quality', measure: 'mean' })).rows).toEqual([]);
    }));
});
