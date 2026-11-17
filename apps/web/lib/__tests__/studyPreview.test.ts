import { presetForm, type FormDefinition } from '@hakemli/core';
import type { DeskPart, PreviewTask } from '@hakemli/db';
import { describe, expect, it } from 'vitest';
import { previewOrder, previewTasks, type PreviewContext } from '../studyPreview';

const CONNECTION = '33333333-3333-4333-8333-333333333333';

const prompt: DeskPart = { modality: 'text', role: 'prompt', text: 'Kısa bir kargo mesajı yaz.' };
const reference: DeskPart = { modality: 'image', role: 'reference', key: 'exports/refs/c-1.jpg' };

const pairTask = (seq = 1): PreviewTask => ({
  seq,
  layout: 'pair',
  items: [
    { slot: 'a', parts: [{ modality: 'text', text: 'Siparişiniz yarın kargoda.' }], fields: { family: 'support', secret_score: 0.9, tags: ['kargo', 'kısa'] } },
    { slot: 'b', parts: [{ modality: 'video', key: 'exports/videos/c-1.mp4', mime: 'video/mp4' }], fields: { family: 'support' } },
  ],
  inputs: [prompt, reference],
  reference: null,
});

const context = (form: FormDefinition, over: Partial<PreviewContext> = {}): PreviewContext => ({
  form,
  fields: [
    { key: 'family', label: 'Aile', visibility: 'shown' },
    { key: 'secret_score', label: null, visibility: 'hidden' },
    { key: 'tags', label: null, visibility: 'shown' },
  ],
  connectionId: CONNECTION,
  viewer: 'user-1',
  ...over,
});

describe('previewTasks', () => {
  it('shows a pair with both outputs, text inline and files through the media route', () => {
    const [task] = previewTasks([pairTask()], context(presetForm('ab_tie', { locale: 'tr' })));
    expect(task?.items.a).toEqual({ modality: 'text', name: 'text', text: 'Siparişiniz yarın kargoda.' });
    expect(task?.items.b).toEqual({ modality: 'video', name: 'c-1.mp4', src: `/api/media?ctx=connection%3A${CONNECTION}&key=exports%2Fvideos%2Fc-1.mp4` });
    expect(task?.id).toBe('preview-1');
    expect(task?.inputs?.map((input) => input.role)).toEqual(['prompt', 'reference']);
    expect(typeof task?.flipped).toBe('boolean');
  });

  it('reads each file under the connection it is in, the dataset\'s own when a part names none (D-040)', () => {
    const OTHER = '44444444-4444-4444-8444-444444444444';
    const task = pairTask();
    const [shown] = previewTasks(
      [{ ...task, items: [{ slot: 'a', parts: [{ modality: 'image', key: 'renders/a.png', source: OTHER }], fields: {} }, task.items[1] as PreviewTask['items'][number]] }],
      context(presetForm('ab_tie', { locale: 'tr' })),
    );
    expect(shown?.items.a.src).toBe(`/api/media?ctx=connection%3A${OTHER}&key=renders%2Fa.png`);
    expect(shown?.items.b?.src).toBe(`/api/media?ctx=connection%3A${CONNECTION}&key=exports%2Fvideos%2Fc-1.mp4`);
  });

  it('shows the fields the form names with their labels, and never a hidden one', () => {
    const form = { ...presetForm('ab_tie', { locale: 'tr' }), show: { inputs: 'all' as const, fields: ['family', 'secret_score', 'tags', 'absent'] } };
    const [task] = previewTasks([pairTask()], context(form));
    expect(task?.fields).toEqual([
      { label: 'Aile', value: 'support' },
      { label: 'tags', value: 'kargo, kısa' },
    ]);
    expect(JSON.stringify(task)).not.toContain('0.9');
  });

  it('pins the reference beside the items and does not list it again among the inputs', () => {
    const [task] = previewTasks([{ ...pairTask(), reference }], context(presetForm('ref_closer', { locale: 'tr' })));
    expect(task?.reference).toMatchObject({ modality: 'image', role: 'reference', name: 'reference' });
    expect(task?.inputs?.map((input) => input.role)).toEqual(['prompt']);
  });

  it('shows a single item alone, unflipped', () => {
    const single: PreviewTask = { ...pairTask(3), layout: 'single', items: [pairTask().items[0] as PreviewTask['items'][number]] };
    const [task] = previewTasks([single], context(presetForm('rating', { locale: 'tr' })));
    expect(task?.items.b).toBeUndefined();
    expect(task?.flipped).toBeUndefined();
  });

  it('chooses the side order from the viewer and the task, the same every time', () => {
    const form = presetForm('ab', { locale: 'tr' });
    const many = Array.from({ length: 16 }, (_, index) => pairTask(index + 1));
    const once = previewTasks(many, context(form)).map((task) => task.flipped);
    expect(previewTasks(many, context(form)).map((task) => task.flipped)).toEqual(once);
    expect(new Set(once).size).toBe(2);
    expect(previewTasks(many, context(form, { viewer: 'user-2' })).map((task) => task.flipped)).not.toEqual(once);
  });

  it('skips a task with nothing to judge', () => {
    const empty: PreviewTask = { ...pairTask(), items: [{ slot: 'a', parts: [], fields: {} }, { slot: 'b', parts: [{ modality: 'text', text: 'b' }], fields: {} }] };
    expect(previewTasks([empty], context(presetForm('ab', { locale: 'tr' })))).toEqual([]);
  });
});

describe('a set\'s preview order', () => {
  it('is every slot once, the same on every look, and not the same for every task', () => {
    const orders = Array.from({ length: 12 }, (_, index) => previewOrder('user-1', `preview-${index}`, 4));
    for (const order of orders) expect([...order].sort().join('')).toBe('abcd');
    expect(previewOrder('user-1', 'preview-3', 4)).toBe(orders[3]);
    expect(new Set(orders).size).toBeGreaterThan(1);
    expect(previewOrder('user-1', 'preview-1', 3)).toHaveLength(3);
  });

  it('is given to a set\'s tasks, with every item', () => {
    const form = presetForm('best_of_n', { locale: 'tr', size: 3 });
    const image = (name: string): DeskPart => ({ modality: 'image', key: `exports/${name}.png` });
    const [shown] = previewTasks(
      [{ seq: 1, layout: 'set', items: [{ slot: 'a', parts: [image('one')], fields: {} }, { slot: 'b', parts: [image('two')], fields: {} }, { slot: 'c', parts: [image('three')], fields: {} }], inputs: [], reference: null }],
      context(form),
    );
    expect(Object.keys(shown?.items ?? {})).toEqual(['a', 'b', 'c']);
    expect(shown?.presented).toBe(previewOrder('user-1', 'preview-1', 3));
  });
});
