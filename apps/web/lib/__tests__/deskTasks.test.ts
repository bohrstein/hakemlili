import { presetForm, resolveForm, type FormDefinition } from '@hakemli/core';
import type { DeskQueueTask } from '@hakemli/db';
import { describe, expect, it } from 'vitest';
import { queueTasks } from '../deskTasks';

const TASK = '7d1f3c2e-5a6b-4c8d-9e0f-1a2b3c4d5e6f';
const OTHER = '8e2a4d3f-6b7c-4d9e-8f10-2b3c4d5e6f70';

const task = (id: string, over: Partial<DeskQueueTask> = {}): DeskQueueTask => ({
  task: id,
  seq: 1,
  position: 1,
  layout: 'pair',
  presented: 'ab',
  items: [
    { slot: 'a', parts: [{ modality: 'video', key: 'exports/clips/1-a.mp4' }], fields: { family: 'ugc', secret: 'x' } },
    { slot: 'b', parts: [{ modality: 'video', key: 'exports/clips/1-b.mp4' }], fields: { family: 'ugc' } },
  ],
  inputs: [{ modality: 'text', role: 'prompt', text: 'Bir mutfakta anlatan kadın' }],
  reference: null,
  answers: null,
  decidedByMe: null,
  ...over,
});

const form = (): FormDefinition => {
  const result = resolveForm({ preset: 'ab_tie', show: { inputs: 'all', fields: ['family', 'secret'] } }, { locale: 'tr' });
  if (!result.ok) throw new Error('form');
  return result.form;
};

describe('queueTasks', () => {
  it('shows each slot\'s file through the media route under the task, in the side order the database chose', () => {
    const { tasks } = queueTasks([task(TASK, { presented: 'ba' })], { form: form(), fields: [{ key: 'family', label: 'Aile' }] });
    expect(tasks[0]?.items.a.src).toBe(`/api/media?ctx=task%3A${TASK}&key=exports%2Fclips%2F1-a.mp4`);
    expect(tasks[0]?.flipped).toBe(true);
    expect(tasks[0]?.id).toBe(TASK);
  });

  it('names the connection a file is in, so two files with one key in two buckets stay apart (D-040)', () => {
    const SOURCE_A = '11111111-1111-4111-8111-111111111111';
    const SOURCE_B = '22222222-2222-4222-8222-222222222222';
    const reference = { modality: 'image' as const, role: 'ref', key: 'exports/ref.jpg', source: SOURCE_B };
    const { tasks } = queueTasks(
      [
        task(TASK, {
          items: [
            { slot: 'a', parts: [{ modality: 'video', key: 'exports/clips/1.mp4', source: SOURCE_A }], fields: {} },
            { slot: 'b', parts: [{ modality: 'video', key: 'exports/clips/1.mp4', source: SOURCE_B }], fields: {} },
          ],
          // The same key in the other connection is another file: still listed among the inputs.
          inputs: [{ ...reference, source: SOURCE_A }, reference],
          reference,
        }),
      ],
      { form: form(), fields: [] },
    );
    expect(tasks[0]?.items.a.src).toBe(`/api/media?ctx=task%3A${TASK}&key=exports%2Fclips%2F1.mp4&source=${SOURCE_A}`);
    expect(tasks[0]?.items.b?.src).toBe(`/api/media?ctx=task%3A${TASK}&key=exports%2Fclips%2F1.mp4&source=${SOURCE_B}`);
    expect(tasks[0]?.reference?.src).toBe(`/api/media?ctx=task%3A${TASK}&key=exports%2Fref.jpg&source=${SOURCE_B}`);
    expect(tasks[0]?.inputs?.map((part) => part.src)).toEqual([`/api/media?ctx=task%3A${TASK}&key=exports%2Fref.jpg&source=${SOURCE_A}`]);
  });

  it('shows the fields the dataset marks shown, with their labels, and never another', () => {
    const { tasks } = queueTasks([task(TASK)], { form: form(), fields: [{ key: 'family', label: 'Aile' }] });
    expect(tasks[0]?.fields).toEqual([{ label: 'Aile', value: 'ugc' }]);
  });

  it('takes the desk up where it was: answers shown, the reviewer\'s own ones undoable', () => {
    const queue = [
      task(TASK, { answers: { better: 'a' }, decidedByMe: true }),
      // Shared mode: someone else's live decision is shown, but is not the reviewer's to take back.
      task(OTHER, { seq: 2, position: 2, answers: { better: 'tie' }, decidedByMe: false }),
      task('9f3b5e40-7c8d-4e0f-9a21-3c4d5e6f7081', { seq: 3, position: 3 }),
    ];
    const { initial } = queueTasks(queue, { form: form(), fields: [] });
    expect(initial).toEqual({ answers: { 0: { better: 'a' }, 1: { better: 'tie' } }, submitted: [0] });
    // Independent mode sends no decidedByMe: every answer there is the reviewer's own.
    expect(queueTasks([task(TASK, { answers: { better: 'b' } })], { form: form(), fields: [] }).initial.submitted).toEqual([0]);
  });

  it('shows a single item alone, and leaves out a task with nothing to judge', () => {
    const single = presetForm('binary', { locale: 'tr' });
    const one = task(TASK, { layout: 'single', presented: 'a', items: [{ slot: 'a', parts: [{ modality: 'text', text: 'Merhaba' }], fields: {} }] });
    const empty = task(OTHER, { layout: 'single', presented: 'a', items: [{ slot: 'a', parts: [], fields: {} }] });
    const { tasks } = queueTasks([one, empty], { form: single, fields: [] });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.items).toEqual({ a: { modality: 'text', name: 'text', text: 'Merhaba' } });
    expect(tasks[0]?.flipped).toBeUndefined();
  });
});

describe('a set in the queue', () => {
  const setForm = (): FormDefinition => {
    const result = resolveForm({ preset: 'best_of_n', size: 3 }, { locale: 'tr' });
    if (!result.ok) throw new Error('form');
    return result.form;
  };
  const part = (name: string) => ({ modality: 'image' as const, key: `exports/${name}.png` });
  const setTask = (over: Partial<DeskQueueTask> = {}): DeskQueueTask =>
    task(TASK, {
      layout: 'set',
      presented: 'cab',
      items: [
        { slot: 'a', parts: [part('one')], fields: {} },
        { slot: 'b', parts: [part('two')], fields: {} },
        { slot: 'c', parts: [part('three')], fields: {} },
      ],
      inputs: [],
      ...over,
    });

  it('keeps every item by its slot and the order the database drew', () => {
    const { tasks } = queueTasks([setTask()], { form: setForm(), fields: [] });
    expect(Object.keys(tasks[0]?.items ?? {})).toEqual(['a', 'b', 'c']);
    expect(tasks[0]?.items.c?.src).toBe(`/api/media?ctx=task%3A${TASK}&key=exports%2Fthree.png`);
    expect(tasks[0]?.presented).toBe('cab');
    expect(tasks[0]).not.toHaveProperty('flipped');
  });

  it('leaves out a task whose set is not whole', () => {
    const missing = setTask({ items: [{ slot: 'a', parts: [part('one')], fields: {} }, { slot: 'b', parts: [part('two')], fields: {} }] });
    const empty = setTask({ items: [{ slot: 'a', parts: [part('one')], fields: {} }, { slot: 'b', parts: [], fields: {} }, { slot: 'c', parts: [part('three')], fields: {} }] });
    expect(queueTasks([missing, empty], { form: setForm(), fields: [] }).tasks).toEqual([]);
  });
});
