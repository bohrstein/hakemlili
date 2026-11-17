import { describe, expect, it } from 'vitest';
import { planTasks, presetForm, resolveForm, validateAnswers, validateSpec, type FormDefinition } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { claimGroup, deskBoard, deskMediaGrant, deskQueue, releaseGroup, submitAnswers, undoAnswer } from '../../src/desk';
import { runImport } from '../../src/importer';
import { DbError, call } from '../../src/rpc';
import { publishStudy, saveStudy, setStudyStatus } from '../../src/studies';
import { DENIED, Tx, actAs, connect, inTx, waitUntilBlocked, type Person } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);

/** Cases of two variants, with an input the form does not show, a reference, a field shown and one kept hidden. */
function items(cases: number) {
  return Array.from({ length: cases }).flatMap((_, c) =>
    ['model-a', 'model-b'].map((variant, v) => ({
      id: `x-${c}-${v}`,
      case: `case-${c}`,
      variant,
      output: [{ type: 'video', path: `clips/${c}-${v}.mp4` }],
      inputs: [
        { role: 'prompt', type: 'text', text: `prompt ${c}` },
        { role: 'reference', type: 'image', path: `refs/${c}.jpg` },
        { role: 'notes', type: 'text', text: 'note for the team only' },
        { role: 'sketch', type: 'image', path: `sketches/${c}.png` },
      ],
      fields: { family: c % 2 ? 'ugc' : 'product', secret: `hidden-value-${c}` },
    })),
  );
}

type World = { org: string; editor: Person; reviewer: Person; second: Person; dataset: string };

async function world(t: Tx, slug = 'acme', cases = 6): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const reviewer = await t.memberOf(org, `reviewer@${slug}.test`, 'viewer');
  const second = await t.memberOf(org, `second@${slug}.test`, 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Videos');
  const bytes = manifest(items(cases));
  const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  await t.admin();
  await t.rows(`update public.dataset_fields set visibility = 'shown' where dataset_id = $1 and key = 'family'`, [dataset]);
  await t.as(editor);
  return { org, editor, reviewer, second, dataset };
}

const AB = {
  name: 'A/B',
  dataset: 'videos',
  slice: {},
  form: {
    preset: 'ab_tie',
    show: { inputs: ['prompt'], fields: ['family', 'secret'] },
    questions: [{}, { type: 'multi', key: 'tags', label: 'Etiketler' }, { type: 'text', key: 'note', label: 'Not' }],
  },
  pairing: { compare: ['model-a', 'model-b'] },
  grouping: { size: 2 },
  responses_per_task: 2,
};

/** Saves and publishes a study as the editor; returns its id and resolved form. */
async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<{ study: string; form: FormDefinition }> {
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec, form: checked.form });
  await publishStudy(t.rpc, study);
  return { study, form: checked.form };
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

describe('the desk', () => {
  it('shows a member of another organization nothing and lets them take nothing; a visitor not even the tables', () =>
    inTx(async (t) => {
      const a = await world(t, 'acme');
      const { study } = await publish(t, a, AB);
      await t.as(a.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [task] = await deskQueue(t.rpc, study, { group });
      await submitAnswers(t.rpc, task?.task as string, { better: 'a' });
      const b = await world(t, 'globex');
      await t.as(b.reviewer);
      for (const table of ['assignments', 'responses', 'response_history', 'answers']) {
        expect(await t.count(`public.${table}`, 'org_id = $1', [a.org]), table).toBe(0);
      }
      expect(await codeOf(deskBoard(t.rpc, study))).toBe('forbidden');
      expect(await codeOf(claimGroup(t.rpc, study))).toBe('forbidden');
      expect(await codeOf(releaseGroup(t.rpc, study, 1))).toBe('forbidden');
      expect(await codeOf(deskQueue(t.rpc, study, { group: 1 }))).toBe('forbidden');
      expect(await codeOf(submitAnswers(t.rpc, task?.task as string, { better: 'b' }))).toBe('forbidden');
      expect(await codeOf(undoAnswer(t.rpc, task?.task as string))).toBe('forbidden');
      expect(await deskMediaGrant(t.rpc, task?.task as string, 'exports/clips/0-0.mp4')).toBeNull();
      await t.anon();
      for (const table of ['assignments', 'responses', 'response_history', 'answers']) {
        expect(await t.errorOf(`select * from public.${table}`), table).toBe(DENIED);
      }
    }));

  it('never sends a variant, a case, an item, a hidden field or an input the form does not show', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, AB);
      const ref = await publish(t, w, { ...AB, name: 'Referans', form: { preset: 'ref_closer', show: { inputs: 'none', fields: [] } }, grouping: undefined });
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const tasks = await deskQueue(t.rpc, study, { group });
      const refTasks = await deskQueue(t.rpc, ref.study);
      const board = await deskBoard(t.rpc, study);
      await t.admin();
      const ids = await t.rows<{ id: string; external_id: string }>(`select id, external_id from public.items where dataset_id = $1`, [w.dataset]);
      const sent = JSON.stringify({ tasks, refTasks, board: { ...board, form: undefined } });
      for (const leak of ['model-a', 'model-b', 'case-', 'secret', 'hidden-value', 'note for the team', 'sketches/', ...ids.flatMap((i) => [i.id, i.external_id])]) {
        expect(sent, leak).not.toContain(leak);
      }
      // What it does send: both slots with their output, the shown field, the shown input, and the pinned reference.
      expect(tasks).toHaveLength(2);
      expect(tasks[0]?.items.map((i) => i.slot)).toEqual(['a', 'b']);
      // The file's connection is an opaque id (0012).
      expect(tasks[0]?.items[0]?.parts).toEqual([{ modality: 'video', key: expect.stringMatching(/^exports\/clips\/\d+-0\.mp4$/), source: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
      expect(Object.keys(tasks[0]?.items[0]?.fields ?? {})).toEqual(['family']);
      expect(tasks[0]?.inputs.map((p) => p.role)).toEqual(['prompt']);
      expect(tasks[0]?.reference).toBeNull();
      expect(refTasks[0]?.inputs).toEqual([]);
      expect(refTasks[0]?.reference).toMatchObject({ modality: 'image', role: 'reference', key: expect.stringMatching(/^exports\/refs\//) });
    }));

  it('issues a group\'s tasks with a side order chosen at random and kept, and lets as many hold it as responses per task', () =>
    inTx(async (t) => {
      const w = await world(t, 'acme', 40);
      const { study } = await publish(t, w, { ...AB, grouping: { size: 40 } });
      await t.as(w.reviewer);
      expect(await claimGroup(t.rpc, study)).toBe(1);
      const tasks = await deskQueue(t.rpc, study, { group: 1, limit: 50 });
      expect(tasks).toHaveLength(40);
      const sides = new Set(tasks.map((task) => task.presented));
      expect(sides).toEqual(new Set(['ab', 'ba']));
      expect((await deskQueue(t.rpc, study, { group: 1, limit: 50 })).map((task) => task.presented)).toEqual(tasks.map((task) => task.presented));
      await t.admin();
      const stored = await t.rows<{ task_id: string; presented: string }>(`select task_id, presented from public.assignments where study_id = $1`, [study]);
      expect(new Map(stored.map((r) => [r.task_id, r.presented]))).toEqual(new Map(tasks.map((task) => [task.task, task.presented])));

      // Two responses per task: a second reviewer may hold the group, a third may not.
      await t.as(w.second);
      expect(await claimGroup(t.rpc, study, 1)).toBe(1);
      await t.as(w.editor);
      expect(await codeOf(claimGroup(t.rpc, study, 1))).toBe('in_use');
      expect(await claimGroup(t.rpc, study)).toBeNull();
      // Giving it back takes back what was not answered; what was answered stays.
      await t.as(w.second);
      const mine = await deskQueue(t.rpc, study, { group: 1, limit: 2 });
      await submitAnswers(t.rpc, mine[0]?.task as string, { better: 'tie' });
      await releaseGroup(t.rpc, study, 1);
      expect((await deskQueue(t.rpc, study, { group: 1, limit: 50 })).map((task) => task.task)).toEqual([mine[0]?.task]);
      // The first reviewer sees the same task unanswered: never another reviewer's answers.
      await t.as(w.reviewer);
      expect((await deskQueue(t.rpc, study, { group: 1, limit: 50 })).find((task) => task.task === mine[0]?.task)?.answers).toBeNull();
      await t.as(w.second);
      const board = await deskBoard(t.rpc, study);
      // The second reviewer's board shows their tie; the first reviewer's shows nothing of it.
      expect(board.groups[0]?.cells.filter((cell) => cell !== null)).toEqual(['tie']);
      expect(board.groups[0]?.myLastAt).toEqual(expect.any(String));
      await t.as(w.reviewer);
      const theirs = await deskBoard(t.rpc, study);
      expect(theirs.groups[0]?.cells.every((cell) => cell === null)).toBe(true);
      expect(theirs.groups[0]?.cells).toHaveLength(40);
      expect(theirs.fields).toEqual([{ key: 'family', label: 'family' }]);
      await t.as(w.second);
      expect(board.groups[0]?.holders.map((h) => [h.email, h.done])).toEqual([
        ['reviewer@acme.test', 0],
        ['second@acme.test', 1],
      ]);
    }));

  it('keeps one response per reviewer and task, written by the database with the time it measured', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, AB);
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [first, second] = await deskQueue(t.rpc, study, { group });
      await t.admin();
      await t.rows(`update public.assignments set issued_at = now() - interval '5 seconds' where task_id = $1`, [first?.task]);
      await t.rows(`update public.assignments set issued_at = now() - interval '10 seconds' where task_id = $1`, [second?.task]);
      await t.as(w.reviewer);
      // What the browser claims about itself changes nothing the database decides.
      const one = await submitAnswers(t.rpc, first?.task as string, { better: 'a', tags: ['  Yavaş   Çekim ', 'el'], note: 'iyi' }, { user_id: w.editor.id, duration_ms: 1 });
      expect(one.durationMs).toBe(5000);
      // From the later of the assignment and the previous answer: the previous answer is later here.
      expect((await submitAnswers(t.rpc, second?.task as string, { better: 'b' })).durationMs).toBe(0);
      const again = await submitAnswers(t.rpc, first?.task as string, { better: 'tie' });
      expect(again.response).toBe(one.response);
      await t.admin();
      expect(await t.count('public.responses', 'task_id = $1', [first?.task])).toBe(1);
      const row = (await t.rows<{ user_id: string; created_at: Date; answers: unknown; client: unknown }>(`select user_id, created_at, answers, client from public.responses where id = $1`, [one.response]))[0];
      expect(row).toMatchObject({ user_id: w.reviewer.id, answers: { better: 'tie' }, client: {} });
      // Slot a's item for "a", none for a tie; one row per label; the text as it was written.
      const slots = await t.rows<{ slot: number; item_id: string }>(`select slot, item_id from public.task_items where task_id = $1 order by slot`, [second?.task]);
      const rows = await t.rows<{ question_key: string; item_id: string | null; value_key: string | null }>(
        `select question_key, item_id, value_key from public.answers where task_id = $1`,
        [second?.task],
      );
      expect(rows).toEqual([{ question_key: 'better', item_id: slots[1]?.item_id, value_key: 'b' }]);
      expect(await t.rows(`select question_key, item_id, value_key, value_text from public.answers where response_id = $1`, [one.response])).toEqual([
        { question_key: 'better', item_id: null, value_key: 'tie', value_text: null },
      ]);
      await t.as(w.reviewer);
      const third = await deskQueue(t.rpc, study, { group });
      expect(third.find((task) => task.task === first?.task)?.answers).toEqual({ better: 'tie' });
      const tagged = await submitAnswers(t.rpc, first?.task as string, { better: 'a', tags: ['  Yavaş   Çekim ', 'el'], note: 'iyi' });
      await t.admin();
      expect(await t.rows(`select question_key, value_key, value_text from public.answers where response_id = $1 order by question_key, value_key`, [tagged.response])).toEqual([
        { question_key: 'better', value_key: 'a', value_text: null },
        { question_key: 'note', value_key: null, value_text: 'iyi' },
        { question_key: 'tags', value_key: 'el', value_text: null },
        { question_key: 'tags', value_key: 'yavaş çekim', value_text: null },
      ]);
      // Nobody writes a response but the desk's function.
      await t.as(w.reviewer);
      expect(
        await t.errorOf(`insert into public.responses (org_id, study_id, task_id, user_id, assignment_id, form_id, shared, answers, duration_ms) select org_id, study_id, task_id, user_id, id, $2, false, '{}', 0 from public.assignments where task_id = $1`, [
          first?.task,
          '00000000-0000-4000-8000-000000000000',
        ]),
      ).toBe(DENIED);
      expect(await codeOf(submitAnswers(t.rpc, first?.task as string, { better: 'left' }))).toBe('invalid');
      expect(await codeOf(submitAnswers(t.rpc, first?.task as string, { better: 'a' }, { blob: 'x'.repeat(5000) }))).toBe('invalid');
      // Undo: the response goes, the task is the reviewer's to answer again.
      await undoAnswer(t.rpc, first?.task as string);
      await t.admin();
      expect(await t.count('public.responses', 'task_id = $1', [first?.task])).toBe(0);
      expect(await t.count('public.answers', 'task_id = $1', [first?.task])).toBe(0);
      expect(await t.value(`select status from public.assignments where task_id = $1 and user_id = $2`, [first?.task, w.reviewer.id])).toBe('issued');
    }));

  it('in shared mode keeps one live decision per task, any holder may change it, and every write stays in the history', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...AB, response_mode: 'shared', responses_per_task: 1 });
      await t.as(w.reviewer);
      expect(await claimGroup(t.rpc, study)).toBe(1);
      expect(await claimGroup(t.rpc, study)).toBe(1);
      await t.as(w.second);
      expect(await codeOf(claimGroup(t.rpc, study, 1))).toBe('in_use');
      expect(await claimGroup(t.rpc, study)).toBe(2);
      expect(await codeOf(claimGroup(t.rpc, study, 3))).toBe('in_use');
      await t.as(w.reviewer);
      const [task] = await deskQueue(t.rpc, study, { group: 1 });
      await submitAnswers(t.rpc, task?.task as string, { better: 'a' });
      expect((await deskQueue(t.rpc, study, { group: 1 }))[0]).toMatchObject({ answers: { better: 'a' }, decidedByMe: true });
      // In shared mode every holder's board shows the live decisions.
      await t.as(w.second);
      expect((await deskBoard(t.rpc, study)).groups[0]?.cells.filter((cell) => cell !== null)).toEqual(['a']);
      await t.as(w.reviewer);
      await releaseGroup(t.rpc, study, 1);

      await t.as(w.second);
      expect(await codeOf(deskQueue(t.rpc, study, { group: 1 }))).toBe('in_use');
      await releaseGroup(t.rpc, study, 2);
      expect(await claimGroup(t.rpc, study, 1)).toBe(1);
      // The reviewer was issued the task, but no longer holds its group.
      await t.as(w.reviewer);
      expect(await codeOf(submitAnswers(t.rpc, task?.task as string, { better: 'tie' }))).toBe('in_use');
      await t.as(w.second);
      const [seen] = await deskQueue(t.rpc, study, { group: 1 });
      // The decision of someone else is shown; changing it makes it this reviewer's.
      expect(seen).toMatchObject({ answers: { better: 'a' }, decidedByMe: false });
      await submitAnswers(t.rpc, task?.task as string, { better: 'b' });
      await t.admin();
      expect(await t.rows(`select user_id, answers from public.responses where task_id = $1`, [task?.task])).toEqual([{ user_id: w.second.id, answers: { better: 'b' } }]);
      expect(await t.rows(`select user_id, answers from public.response_history where task_id = $1 order by id`, [task?.task])).toEqual([
        { user_id: w.reviewer.id, answers: { better: 'a' } },
        { user_id: w.second.id, answers: { better: 'b' } },
      ]);

      // Only one's own decision can be taken back; taking it back brings the one before it.
      await t.as(w.reviewer);
      expect(await codeOf(undoAnswer(t.rpc, task?.task as string))).toBe('in_use');
      await t.as(w.second);
      await undoAnswer(t.rpc, task?.task as string);
      await t.admin();
      expect(await t.rows(`select user_id, answers from public.responses where task_id = $1`, [task?.task])).toEqual([{ user_id: w.reviewer.id, answers: { better: 'a' } }]);
      expect(await t.rows(`select value_key from public.answers where task_id = $1`, [task?.task])).toEqual([{ value_key: 'a' }]);
      expect(await t.count('public.response_history', 'task_id = $1', [task?.task])).toBe(3);
      // The reviewer takes theirs back too: nothing is left but the history.
      await t.rows(`update public.groups set claimed_by = $2 where study_id = $1 and number = 1`, [study, w.reviewer.id]);
      await t.as(w.reviewer);
      await undoAnswer(t.rpc, task?.task as string);
      await t.admin();
      expect(await t.count('public.responses', 'task_id = $1', [task?.task])).toBe(0);
      expect(await t.rows(`select user_id, answers from public.response_history where task_id = $1 order by id`, [task?.task])).toEqual([
        { user_id: w.reviewer.id, answers: { better: 'a' } },
        { user_id: w.second.id, answers: { better: 'b' } },
        { user_id: w.second.id, answers: null },
        { user_id: w.reviewer.id, answers: null },
      ]);
      expect(await t.errorOf(`update public.response_history set answers = null where task_id = $1`, [task?.task])).toBe(DENIED);
      expect(await t.errorOf(`update public.response_history set user_id = $2 where task_id = $1`, [task?.task, w.editor.id])).toBe(DENIED);
      // An account removed: its entries stay, without their author.
      await t.rows(`delete from auth.users where id = $1`, [w.second.id]);
      expect((await t.rows<{ user_id: string | null }>(`select user_id from public.response_history where task_id = $1 order by id`, [task?.task])).map((r) => r.user_id)).toEqual([
        w.reviewer.id,
        null,
        null,
        w.reviewer.id,
      ]);
    }));

  it('stops issuing when paused, and taking answers when closed', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, AB);
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [task] = await deskQueue(t.rpc, study, { group });
      await t.as(w.editor);
      await setStudyStatus(t.rpc, study, 'paused');
      await t.as(w.second);
      expect(await codeOf(claimGroup(t.rpc, study))).toBe('in_use');
      await t.as(w.reviewer);
      expect(await deskQueue(t.rpc, study, { group })).toHaveLength(2);
      await submitAnswers(t.rpc, task?.task as string, { better: 'a' });
      await t.as(w.editor);
      await setStudyStatus(t.rpc, study, 'closed');
      await t.as(w.reviewer);
      expect(await codeOf(submitAnswers(t.rpc, task?.task as string, { better: 'b' }))).toBe('in_use');
      expect(await codeOf(undoAnswer(t.rpc, task?.task as string))).toBe('in_use');
      expect(await codeOf(deskQueue(t.rpc, study, { group }))).toBe('in_use');
      expect((await deskBoard(t.rpc, study)).study.status).toBe('closed');
    }));

  it('without groups, gives each task to as many people as it needs, and again when an issued one went stale', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...AB, grouping: undefined, responses_per_task: 1 });
      await t.as(w.reviewer);
      expect(await codeOf(claimGroup(t.rpc, study))).toBe('invalid');
      expect(await codeOf(deskQueue(t.rpc, study, { group: 1 }))).toBe('invalid');
      const mine = await deskQueue(t.rpc, study, { limit: 4 });
      expect(mine.map((task) => task.seq)).toEqual([1, 2, 3, 4]);
      await t.as(w.second);
      expect((await deskQueue(t.rpc, study, { limit: 4 })).map((task) => task.seq)).toEqual([5, 6]);
      await t.as(w.reviewer);
      await submitAnswers(t.rpc, mine[0]?.task as string, { better: 'a' });
      await t.admin();
      await t.rows(`update public.assignments set issued_at = now() - interval '31 minutes' where study_id = $1 and user_id = $2 and status = 'issued'`, [study, w.reviewer.id]);
      await t.as(w.editor);
      // Seq 1 was answered; 2 to 4 went stale and are free again.
      expect((await deskQueue(t.rpc, study, { limit: 10 })).map((task) => task.seq)).toEqual([2, 3, 4]);
      // Paused: what was issued stays, nothing new is.
      await setStudyStatus(t.rpc, study, 'paused');
      await t.as(w.second);
      expect((await deskQueue(t.rpc, study, { limit: 10 })).map((task) => task.seq)).toEqual([5, 6]);
      await t.admin();
      await t.rows(`delete from public.assignments where study_id = $1 and user_id = $2`, [study, w.second.id]);
      await t.as(w.second);
      expect(await deskQueue(t.rpc, study, { limit: 10 })).toEqual([]);
    }));

  it('signs only the parts it shows of a task issued to the caller', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...AB, form: { preset: 'ref_closer', show: { inputs: ['prompt'], fields: [] } } });
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [task] = await deskQueue(t.rpc, study, { group });
      const output = task?.items[0]?.parts[0]?.key as string;
      const reference = task?.reference?.key as string;
      expect((await deskMediaGrant(t.rpc, task?.task as string, output))?.keys).toEqual([output]);
      expect((await deskMediaGrant(t.rpc, task?.task as string, reference))?.keys).toEqual([reference]);
      expect((await deskMediaGrant(t.rpc, task?.task as string, 'exports/clips/99-0.mp4'))?.keys).toEqual([]);
      // The item has this file, but as an input the form does not show.
      await t.admin();
      const sketch = await t.value<string>(
        `select p.storage_key from public.task_items ti join public.item_parts p on p.item_id = ti.item_id where ti.task_id = $1 and p.role = 'sketch' limit 1`,
        [task?.task],
      );
      await t.as(w.reviewer);
      expect((await deskMediaGrant(t.rpc, task?.task as string, sketch))?.keys).toEqual([]);
      expect(await deskMediaGrant(t.rpc, task?.task as string, output)).toMatchObject({ connection: { bucket: 'example-bucket', prefix: 'exports' } });
      await t.as(w.second);
      expect(await deskMediaGrant(t.rpc, task?.task as string, output)).toBeNull();
    }));

  it('lets a dataset or organization with answers go whole', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...AB, response_mode: 'shared', responses_per_task: 1 });
      await t.as(w.reviewer);
      const group = await claimGroup(t.rpc, study);
      const [task] = await deskQueue(t.rpc, study, { group });
      await submitAnswers(t.rpc, task?.task as string, { better: 'a' });
      await t.admin();
      const thenCommit = (statement: string) => t.errorOf(`${statement}; set constraints all immediate; set constraints all deferred`);
      expect(await thenCommit(`delete from public.datasets where id = '${w.dataset}'`)).toBeNull();
      for (const table of ['assignments', 'responses', 'response_history', 'answers']) expect(await t.count(`public.${table}`, 'org_id = $1', [w.org]), table).toBe(0);
    }));
});

describe('the console\'s preview of the desk', () => {
  it('shows the first tasks a spec makes, in the planner\'s order and only as the desk will show them', () =>
    inTx(async (t) => {
      const w = await world(t);
      const other = await world(t, 'globex');
      const checked = validateSpec(AB);
      if (!checked.ok) throw new Error('core refused the spec');
      const preview = (spec: unknown, limit: number) => call(t.rpc, 'console_study_preview', { p_org: w.org, p_spec: spec, p_form: checked.form, p_limit: limit });
      await t.as(w.reviewer);
      const answer = (await preview(AB, 3)) as { ok: boolean; tasks: { seq: number; items: { slot: string; parts: { key: string }[] }[] }[] };
      await t.admin();
      const rows = await t.rows<{ id: string; case_key: string; variant: string; fields: Record<string, unknown> }>(`select external_id as id, case_key, variant, fields from public.items where dataset_id = $1`, [w.dataset]);
      const plan = planTasks(rows.map((r) => ({ id: r.id, case: r.case_key, variant: r.variant, inputRoles: [], fields: r.fields })), { layout: 'pair', pairing: { compare: ['model-a', 'model-b'] }, seed: '' });
      // An item's output is clips/<case>-<variant>.mp4, so the keys say which items a task holds.
      const keyOf = (id: string) => `exports/clips/${id.slice(2)}.mp4`;
      expect(answer.ok).toBe(true);
      expect(answer.tasks.map((task) => [task.seq, task.items.map((i) => i.parts[0]?.key)])).toEqual(plan.tasks.slice(0, 3).map((task) => [task.seq, task.items.map(keyOf)]));
      const sent = JSON.stringify(answer);
      for (const leak of ['model-a', 'model-b', 'case-', 'secret', 'hidden-value', 'note for the team', 'sketches/', ...rows.map((r) => `"${r.id}"`)]) expect(sent, leak).not.toContain(leak);
      expect(answer.tasks[0]).toMatchObject({ layout: 'pair', inputs: [{ role: 'prompt', modality: 'text' }], reference: null, items: [{ slot: 'a', fields: { family: expect.any(String) } }, { slot: 'b' }] });

      await t.as(w.reviewer);
      expect(((await preview(AB, 100)) as { tasks: unknown[] }).tasks).toHaveLength(6);
      expect(((await preview(AB, 0)) as { tasks: unknown[] }).tasks).toHaveLength(1);
      expect(await preview({ ...AB, dataset: 'nope' }, 3)).toEqual({ ok: false, problems: [{ code: 'not_found', at: 'dataset' }] });
      expect(await codeOf(preview({ ...AB, pairing: undefined }, 3))).toBe('invalid');
      await t.as(other.reviewer);
      expect(await codeOf(preview(AB, 3))).toBe('forbidden');
    }));
});

describe('answers', () => {
  it('are accepted, refused and tidied by the database exactly as core does it', () =>
    inTx(async (t) => {
      await t.admin();
      const resolved = (input: unknown) => {
        const result = resolveForm(input, { locale: 'tr' });
        if (!result.ok) throw new Error(JSON.stringify(result.problems));
        return result.form;
      };
      const pair = resolved({ preset: 'ab_tie', questions: [{}, { type: 'multi', key: 'tags', label: 'Etiketler' }, { type: 'text', key: 'note', label: 'Not', required: true, maxLength: 10 }] });
      const checklist = resolved({ preset: 'checklist' });
      const classify = resolved({ preset: 'classify', questions: [{ key: 'kind', label: 'Tür', options: [{ key: 'x', label: 'X' }, { key: 'y', label: 'Y' }] }, { type: 'multi', key: 'labels', label: 'Etiketler', options: [{ key: 'p', label: 'P' }, { key: 'q', label: 'Q' }], allowCustom: false, min: 1, max: 1, required: false }] });
      const rating = presetForm('rating', { locale: 'tr' });
      const twoTags = resolved({ preset: 'binary', questions: [{}, { type: 'multi', key: 'tags', label: 'Etiketler', allowCustom: true, min: 2, required: false }] });
      const cases: [FormDefinition, unknown][] = [
        [pair, { better: 'a', note: 'kısa' }],
        [pair, { better: 'both_bad', tags: ['Işık', '  çok   karanlık  '], note: 'x' }],
        [pair, { better: 'a', tags: ['ÇOK İYİ', 'Ağır Çekim', 'el\tile'], note: 'x' }],
        [pair, { better: 'left', note: 'x' }],
        [pair, { better: 1, note: 'x' }],
        [pair, { note: 'x' }],
        [pair, { better: '   ', note: 'x' }],
        [pair, { better: 'a' }],
        [pair, { better: 'a', note: 'x'.repeat(11) }],
        [pair, { better: 'a', note: 'x', colour: 'red' }],
        [pair, { better: 'a', note: 'x', tags: ['el', 'El'] }],
        [pair, { better: 'a', note: 'x', tags: ['   '] }],
        [pair, { better: 'a', note: 'x', tags: [] }],
        [pair, { better: 'a', note: 'x', tags: ['x'.repeat(61)] }],
        [pair, { better: 'a', note: 'x', tags: 'el' }],
        [pair, { better: 'a', note: 'x', tags: [1] }],
        [pair, { better: 'a', note: 'x', tags: null }],
        [rating, { score: 3 }],
        [rating, { [rating.questions[0]?.key as string]: 3 }],
        [rating, { [rating.questions[0]?.key as string]: 0 }],
        [rating, { [rating.questions[0]?.key as string]: 5 }],
        [rating, { [rating.questions[0]?.key as string]: 2.5 }],
        [rating, { [rating.questions[0]?.key as string]: '3' }],
        [checklist, Object.fromEntries(checklist.questions.map((q) => [q.key, 'yes']))],
        [checklist, Object.fromEntries(checklist.questions.slice(1).map((q) => [q.key, 'no']))],
        [classify, { kind: 'x' }],
        [classify, { kind: 'x', labels: ['p'] }],
        [classify, { kind: 'x', labels: ['p', 'q'] }],
        [classify, { kind: 'x', labels: ['r'] }],
        [classify, { kind: 'x', labels: ['p', 'p'] }],
        [twoTags, { [twoTags.questions[0]?.key as string]: 'good', tags: ['el', 'yüz'] }],
        [twoTags, { [twoTags.questions[0]?.key as string]: 'good', tags: ['el'] }],
        [twoTags, { [twoTags.questions[0]?.key as string]: 'good', tags: ['   '] }],
        [pair, null],
        [pair, ['a']],
      ];
      for (const [form, given] of cases) {
        const core = validateAnswers(form, given);
        const sql = await t.value<{ answers?: unknown; problem?: string }>(`select private.answers_check($1, $2)`, [JSON.stringify(form), JSON.stringify(given)]);
        const label = JSON.stringify(given);
        expect(sql.answers !== undefined, label).toBe(core.ok);
        if (core.ok) expect(sql.answers, label).toEqual(core.answers);
      }
    }));
});

describe('two claims at once', () => {
  // Commits, so the two sessions see one study; it cleans up after itself, except for audit rows.
  it('never give the same group to two people in shared mode', async () => {
    const admin = await connect();
    const first = await connect();
    const second = await connect();
    const tag = Math.random().toString(36).slice(2, 10);
    let org: string | undefined;
    const people: Person[] = [];
    try {
      await admin.query('begin');
      const t = new Tx(admin);
      const w = await world(t, `race-${tag}`);
      org = w.org;
      people.push(w.editor, w.reviewer, w.second);
      const { study } = await publish(t, w, { ...AB, response_mode: 'shared', responses_per_task: 1 });
      await admin.query('commit');

      // The first takes a group and has not committed when the second asks for any free one.
      await first.query('begin');
      await actAs(first, w.reviewer);
      const one = (await first.query(`select public.desk_claim($1) as n`, [study])).rows[0].n as number;
      await second.query('begin');
      await actAs(second, w.second);
      const two = (await second.query(`select public.desk_claim($1) as n`, [study])).rows[0].n as number;
      expect(one).toBe(1);
      expect(two).toBe(2);
      await second.query('rollback');

      // Asked for the very group the first holds, the second waits for it, then hears it is taken.
      await second.query('begin');
      await actAs(second, w.second);
      const pid = (await second.query(`select pg_backend_pid() as pid`)).rows[0].pid as number;
      const outcome = second.query(`select public.desk_claim($1, 1)`, [study]).then(
        () => null,
        (error: { code?: string }) => error.code ?? 'unknown',
      );
      const blocked = await waitUntilBlocked(admin, pid);
      await first.query('commit');
      const code = await outcome;
      await second.query('rollback');
      expect(blocked, 'the second claim should wait for the first').toBe(true);
      expect(code).toBe('55006');
      const holders = await admin.query(`select number, claimed_by from public.groups where study_id = $1 and claimed_by is not null`, [study]);
      expect(holders.rows).toEqual([{ number: 1, claimed_by: w.reviewer.id }]);
    } finally {
      await admin.query('rollback').catch(() => undefined);
      await first.query('rollback').catch(() => undefined);
      await second.query('rollback').catch(() => undefined);
      if (org) await admin.query(`delete from public.organizations where id = $1`, [org]);
      for (const person of people) await admin.query(`delete from auth.users where id = $1`, [person.id]);
      await Promise.all([admin.end(), first.end(), second.end()]);
    }
  });
});
