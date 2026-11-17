import { describe, expect, it } from 'vitest';
import { insightRows, parseForm, planTasks, presetForm, validateSpec, type FormDefinition } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskMediaGrant, deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { insight } from '../../src/insights';
import { DbError } from '../../src/rpc';
import { previewStudy, publishStudy, saveStudy, validateStudy } from '../../src/studies';
import { inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const codeOf = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

const VARIANTS = ['m1', 'm2', 'm3'];
/** Four whole cases of three variants, one case missing m3, one item of another variant and one without a case. */
const ITEMS = [
  ...['c1', 'c2', 'c3', 'c4'].flatMap((c) => VARIANTS.map((v) => ({ id: `${c}-${v}`, case: c, variant: v, output: [{ type: 'image', path: `shots/${c}/x${VARIANTS.indexOf(v) * 7 + 3}.png` }], fields: { family: c < 'c3' ? 'ugc' : 'product' } }))),
  { id: 'c5-m1', case: 'c5', variant: 'm1', output: [{ type: 'text', text: 'x' }] },
  { id: 'c5-m2', case: 'c5', variant: 'm2', output: [{ type: 'text', text: 'x' }] },
  { id: 'c1-old', case: 'c1', variant: 'old', output: [{ type: 'text', text: 'x' }] },
  { id: 'loose', output: [{ type: 'text', text: 'x' }] },
];

const SET = { name: 'Üç model', dataset: 'shots', slice: {}, form: { preset: 'best_of_n' }, pairing: { compare: ['m2', 'm3', 'm1'] }, responses_per_task: 3, seed: 'nov' };

type World = { org: string; editor: Person; r1: Person; r2: Person; r3: Person; dataset: string };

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
  return { org, editor, r1, r2, r3, dataset };
}

function checked(spec: Record<string, unknown>): FormDefinition {
  const result = validateSpec(spec);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.form;
}

async function publish(t: Tx, w: World, spec: Record<string, unknown> = SET): Promise<{ study: string; form: FormDefinition }> {
  const form = checked(spec);
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec, form });
  await publishStudy(t.rpc, study);
  return { study, form };
}

describe('a set form', () => {
  it('is checked by the database as core checks it', () =>
    inTx(async (t) => {
      await t.admin();
      const four = presetForm('best_of_n', { locale: 'tr' });
      const pick = four.questions[0] as { options: { key: string; label: string }[] };
      const options = (keys: string[]) => keys.map((key) => ({ key, label: key }));
      const forms: unknown[] = [
        four,
        presetForm('best_of_n', { locale: 'tr', size: 8 }),
        { ...four, size: undefined },
        { ...four, size: 2 },
        { ...four, size: 9 },
        { ...four, size: 3 },
        { ...four, questions: [{ ...pick, options: options(['a', 'b', 'c']) }] },
        { ...four, questions: [{ ...pick, options: options(['a', 'b', 'c', 'x']) }] },
        { ...four, questions: [{ ...pick, options: options(['a', 'b', 'c', 'tie']) }] },
        { ...four, questions: [{ ...pick, options: options(['sharp', 'soft']) }] },
        // A set has no draw, whatever else the question asks.
        { ...four, questions: [{ ...pick, options: options(['sharp', 'tie']) }] },
        { ...four, questions: [{ ...pick, options: options(['both_bad', 'soft']) }] },
        { ...presetForm('binary', { locale: 'tr' }), size: 4 },
        { ...presetForm('ab_tie', { locale: 'tr' }), size: 3 },
      ];
      for (const form of forms) {
        const db = await t.value<string | null>(`select private.form_problem($1::jsonb)`, [JSON.stringify(form)]);
        expect(db === null, JSON.stringify(form).slice(0, 120)).toBe(parseForm(form).ok);
      }
    }));
});

describe('a set study', () => {
  it('counts before publishing what it will make and leave out, as core\'s planner does', () =>
    inTx(async (t) => {
      const w = await world(t);
      const answer = await validateStudy(t.rpc, w.org, SET, checked(SET));
      if (!answer.ok) throw new Error('refused');
      const plan = planTasks(ITEMS.map((i) => ({ id: i.id, case: i.case ?? null, variant: i.variant ?? null, inputRoles: [], fields: {} })), { layout: 'set', pairing: { compare: SET.pairing.compare }, seed: 'nov' });
      expect(answer).toMatchObject({ items: 16, tasks: plan.tasks.length, report: plan.report });
      expect(plan.report).toMatchObject({ missingPartner: 1, otherVariant: 1, noCase: 1 });
    }));

  it('refuses a pairing that does not name as many variants as the form shows, or names none', () =>
    inTx(async (t) => {
      const w = await world(t);
      const four = presetForm('best_of_n', { locale: 'tr' });
      const three = checked(SET);
      for (const [spec, form] of [
        [SET, four],
        [{ ...SET, pairing: { compare: ['m1', 'm2', 'm3', 'old'] } }, three],
        [{ ...SET, pairing: { all_pairs: true } }, three],
        [{ ...SET, pairing: { compare: ['m1', 'm2'] } }, three],
        [{ ...SET, pairing: undefined }, three],
        [{ ...SET, pairing: { compare: ['m1', 'm2', 'm1'] } }, three],
      ] as const) {
        expect(await codeOf(validateStudy(t.rpc, w.org, spec, form)), JSON.stringify(spec.pairing)).toBe('invalid');
        expect(await codeOf(saveStudy(t.rpc, w.org, { spec, form })), JSON.stringify(spec.pairing)).toBe('invalid');
      }
      // The spec's own check says so too, before the form is looked at: a set names three variants at least.
      const problem = (pairing: unknown) => t.value<string | null>(`select private.study_spec_problem($1, 'set')`, [JSON.stringify({ ...SET, pairing })]);
      await t.admin();
      expect(await problem({ compare: ['m1', 'm2', 'm3'] })).toBeNull();
      expect(await problem({ compare: ['m1', 'm2'] })).toBe('pairing');
      expect(await problem({ all_pairs: true })).toBe('pairing');
      await t.as(w.editor);
      // A pair still takes two, and only two.
      const pair = { ...SET, form: { preset: 'ab_tie' } };
      expect(await codeOf(validateStudy(t.rpc, w.org, pair, presetForm('ab_tie', { locale: 'tr' })))).toBe('invalid');
    }));

  it('writes the planner\'s tasks, each compared variant in the slot of its place in the list', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w);
      await t.admin();
      const tasks = await t.rows<{ seq: number; layout: string; items: string[] }>(
        `select t.seq, t.layout, array_agg(i.external_id order by ti.slot) as items from public.tasks t
         join public.task_items ti on ti.task_id = t.id join public.items i on i.id = ti.item_id where t.study_id = $1 group by t.id order by t.seq`,
        [study],
      );
      const plan = planTasks(ITEMS.map((i) => ({ id: i.id, case: i.case ?? null, variant: i.variant ?? null, inputRoles: [], fields: {} })), { layout: 'set', pairing: { compare: SET.pairing.compare }, seed: 'nov' });
      expect(tasks.map((task) => [task.seq, task.layout, task.items])).toEqual(plan.tasks.map((task) => [task.seq, 'set', task.items]));
      expect(tasks[0]?.items.map((id) => id.slice(3))).toEqual(['m2', 'm3', 'm1']);
    }));

  it('shows the console\'s preview with every slot', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.r1);
      const preview = await previewStudy(t.rpc, w.org, SET, checked(SET), 2);
      if (!preview.ok) throw new Error('no preview');
      expect(preview.tasks).toHaveLength(2);
      expect(preview.tasks[0]).toMatchObject({ layout: 'set', items: [{ slot: 'a' }, { slot: 'b' }, { slot: 'c' }] });
      expect(JSON.stringify(preview)).not.toMatch(/m[123]/);
    }));
});

describe('a set on the desk', () => {
  it('is issued in an order drawn per reviewer and kept, and names no variant', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w);
      const orders = new Set<string>();
      for (const person of [w.r1, w.r2, w.r3]) {
        await t.as(person);
        const queue = await deskQueue(t.rpc, study, { limit: 50 });
        expect(queue).toHaveLength(4);
        for (const task of queue) {
          expect(task.layout).toBe('set');
          expect(task.items.map((item) => item.slot)).toEqual(['a', 'b', 'c']);
          expect([...task.presented].sort().join('')).toBe('abc');
          orders.add(task.presented);
        }
        // Asked again, the order is the one that was drawn.
        expect((await deskQueue(t.rpc, study, { limit: 50 })).map((task) => task.presented)).toEqual(queue.map((task) => task.presented));
        for (const leak of ['m1', 'm2', 'm3', 'old', 'case']) expect(JSON.stringify(queue), leak).not.toContain(leak);
      }
      // Twelve draws from six orders: all the same would be one chance in 6^11.
      expect(orders.size).toBeGreaterThan(1);
    }));

  it('writes a pick against the item picked, whatever place it was shown in, and signs every slot\'s file', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w);
      await t.as(w.r1);
      const [task] = await deskQueue(t.rpc, study, { limit: 1 });
      const taskId = task?.task as string;
      expect(await codeOf(submitAnswers(t.rpc, taskId, { best: 'd' }))).toBe('invalid');
      expect(await codeOf(submitAnswers(t.rpc, taskId, { best: 'tie' }))).toBe('invalid');
      await submitAnswers(t.rpc, taskId, { best: 'b' });
      for (const item of task?.items ?? []) {
        const key = item.parts[0]?.key as string;
        expect((await deskMediaGrant(t.rpc, taskId, key))?.keys, item.slot).toEqual([key]);
      }
      await t.admin();
      const picked = await t.value<string>(`select i.external_id from public.answers a join public.items i on i.id = a.item_id where a.task_id = $1`, [taskId]);
      // Slot b holds the second compared variant.
      expect(picked.slice(3)).toBe('m3');
    }));
});

describe('a set\'s results', () => {
  it('are the share of each variant picked, with the answers behind them, and never broken down by variant', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w);
      // Slot a is m2, b is m3, c is m1. r1 always picks a; r2 picks b on the first two cases, c after; r3 answers one.
      await t.admin();
      const tasks = await t.rows<{ id: string; kase: string }>(
        `select t.id, i.case_key as kase from public.tasks t join public.task_items ti on ti.task_id = t.id and ti.slot = 0 join public.items i on i.id = ti.item_id where t.study_id = $1`,
        [study],
      );
      const pickOf = (person: string, kase: string) => (person === 'r1' ? 'a' : person === 'r2' ? (kase < 'c3' ? 'b' : 'c') : kase === 'c1' ? 'b' : null);
      for (const [name, person] of [['r1', w.r1], ['r2', w.r2], ['r3', w.r3]] as const) {
        await t.as(person);
        await deskQueue(t.rpc, study, { limit: 50 });
        for (const task of tasks) {
          const pick = pickOf(name, task.kase);
          if (pick) await submitAnswers(t.rpc, task.id, { best: pick });
        }
      }
      await t.as(w.editor);
      const share = await insight(t.rpc, { study, question: 'best', measure: 'share' });
      // Nine picks: m2 four times (r1), m3 three (r2 twice, r3 once), m1 twice (r2).
      expect(share.rows).toEqual([{ group: {}, n: 9, counts: { m1: 2, m2: 4, m3: 3 } }]);
      expect(insightRows('share', share.rows)[0]?.value).toMatchObject({ m2: 4 / 9 });

      const byFamily = await insight(t.rpc, { study, question: 'best', measure: 'share', by: ['field:family'] });
      expect(byFamily.rows).toEqual([
        { group: { 'field:family': 'product' }, n: 4, counts: { m1: 2, m2: 2 } },
        { group: { 'field:family': 'ugc' }, n: 5, counts: { m2: 2, m3: 3 } },
      ]);

      const list = await insight(t.rpc, { study, question: 'best', measure: 'list' });
      const [entry] = 'entries' in (list.rows[0] ?? {}) ? (list.rows[0] as { entries: { items: string[]; variants: string[]; value: unknown }[] }).entries : [];
      expect(entry?.variants).toEqual(['m2', 'm3', 'm1']);
      expect(entry?.items).toHaveLength(3);

      expect(await codeOf(insight(t.rpc, { study, question: 'best', measure: 'share', by: ['variant'] }))).toBe('invalid');
      expect(await codeOf(insight(t.rpc, { study, question: 'best', measure: 'win_rate' }))).toBe('invalid');
    }));
});
