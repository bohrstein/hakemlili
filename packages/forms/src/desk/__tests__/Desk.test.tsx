import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PRESET_KEYS, PRESETS, presetForm } from '@hakemli/core';
import { Desk, PHONE, namedMarks, scoreMarks, shownItems, shownOrder, type DeskTask } from '../Desk';
import { DESK_LABELS } from './labels';

const video = (name: string) => ({ modality: 'video' as const, name, src: `/media/${name}` });
const tasks = (pair: boolean): DeskTask[] => [
  { id: 't1', items: pair ? { a: video('a.mp4'), b: video('b.mp4') } : { a: video('a.mp4') }, reference: { modality: 'image', name: 'reference', src: '/media/ref.jpg' } },
  { id: 't2', items: pair ? { a: video('c.mp4'), b: video('d.mp4') } : { a: video('c.mp4') } },
];
const setTasks = (): DeskTask[] => [
  { id: 's1', items: { a: video('a.mp4'), b: video('b.mp4'), c: video('c.mp4'), d: video('d.mp4') }, presented: 'cadb' },
  { id: 's2', items: { a: video('e.mp4'), b: video('f.mp4'), c: video('g.mp4'), d: video('h.mp4') }, presented: 'abcd' },
];

describe('Desk', () => {
  it('renders every Phase 1a preset in each of its layouts', () => {
    for (const key of PRESET_KEYS) {
      for (const layout of PRESETS[key].layouts) {
        const form = presetForm(key, { locale: 'tr', layout });
        const out = renderToStaticMarkup(<Desk form={form} tasks={layout === 'set' ? setTasks() : tasks(layout === 'pair')} labels={DESK_LABELS} mode="preview" />);
        expect(out, `${key} ${layout}`).toContain('data-theme="dark"');
        for (const question of form.questions) expect(out, `${key} ${question.key}`).toContain(question.label);
      }
    }
  });

  it('says it is a preview, and shows where the reviewer is', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain(DESK_LABELS.preview);
    expect(out).toContain('>1 / 2<');
    expect(out).not.toContain('role="dialog"');
  });

  it('shows a live desk without the preview mark, and the keys to undo and submit', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('binary', { locale: 'tr' })} tasks={tasks(false)} labels={DESK_LABELS} mode="live" />);
    expect(out).not.toContain(DESK_LABELS.preview);
    expect(out).toContain(`>U</kbd> ${DESK_LABELS.undo}`);
    expect(out).toContain(`>Enter</kbd> ${DESK_LABELS.submit}`);
  });

  it('shows a pair shown the other way round with item b on the left', () => {
    const flipped = tasks(true).map((task) => ({ ...task, flipped: true }));
    const out = renderToStaticMarkup(<Desk form={presetForm('ab', { locale: 'tr' })} tasks={flipped} labels={DESK_LABELS} mode="preview" />);
    expect(out.indexOf('/media/b.mp4')).toBeLessThan(out.indexOf('/media/a.mp4'));
  });

  it('takes a queue up where it was left, and offers what comes next at its end', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    const resumed = renderToStaticMarkup(<Desk form={form} tasks={tasks(true)} labels={DESK_LABELS} mode="live" initial={{ answers: { 0: { better: 'a' } }, submitted: [0] }} />);
    expect(resumed).toContain('/media/c.mp4');
    expect(resumed).not.toContain('/media/a.mp4');
    const finished = renderToStaticMarkup(
      <Desk form={form} tasks={tasks(true)} labels={DESK_LABELS} mode="live" initial={{ answers: { 0: { better: 'a' }, 1: { better: 'b' } }, submitted: [0, 1] }} doneActions={<a href="/next">next group</a>} />,
    );
    expect(finished).toContain(DESK_LABELS.done);
    expect(finished).toContain('<a href="/next">next group</a>');
  });
});

describe('a set on the desk', () => {
  it('shows a task\'s items in the order drawn for the reviewer', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('best_of_n', { locale: 'tr' })} tasks={setTasks()} labels={DESK_LABELS} mode="preview" />);
    const shown = [...out.matchAll(/src="\/media\/([a-h])\.mp4"/g)].map((match) => match[1]);
    expect(shown).toEqual(['c', 'a', 'd', 'b']);
  });

  it('knows the order of every layout, and puts the items in it', () => {
    const [set] = setTasks() as [DeskTask];
    expect(shownOrder(set, 'set')).toBe('cadb');
    expect(shownOrder({ flipped: true }, 'pair')).toBe('ba');
    expect(shownOrder({ presented: 'ba' }, 'pair')).toBe('ba');
    expect(shownOrder({}, 'pair')).toBe('ab');
    expect(shownOrder({ presented: 'cadb', flipped: true }, 'single')).toBe('ab');
    expect(Object.entries(shownItems(set, 'cadb')).map(([place, part]) => [place, part?.name])).toEqual([['a', 'c.mp4'], ['b', 'a.mp4'], ['c', 'd.mp4'], ['d', 'b.mp4']]);
    const pair: DeskTask = { id: 'p', items: { a: video('a.mp4'), b: video('b.mp4') } };
    expect(shownItems(pair, 'ba')).toEqual({ a: pair.items.b, b: pair.items.a });
    expect(shownItems({ id: 'one', items: { a: video('a.mp4') } }, 'ab')).toEqual({ a: video('a.mp4') });
  });
});

describe('a ranking on the desk', () => {
  it('says on each item what it was named, by the place it is shown at', () => {
    const [order] = presetForm('ranking', { locale: 'tr' }).questions;
    const [ends] = presetForm('best_worst', { locale: 'tr' }).questions;
    // Shown as c, a, d, b: item a (named first) stands second, item c first.
    expect(namedMarks(order as never, ['a', 'c'], 'cadb', DESK_LABELS)).toEqual({ b: '1.', a: '2.' });
    expect(namedMarks(ends as never, ['b', 'd'], 'cadb', DESK_LABELS)).toEqual({ d: 'En iyi', c: 'En kötü' });
    expect(namedMarks(order as never, undefined, 'cadb', DESK_LABELS)).toEqual({});
  });

  it('opens with nothing named: no item carries a word, and the first press will name the first place', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('ranking', { locale: 'tr' })} tasks={setTasks()} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain('Sıradaki: 1.');
    expect(out).not.toContain('bg-mark px-1.5');
  });
});

describe('a score per item on the desk', () => {
  it('says each item\'s score on it, by the place it is shown at', () => {
    // Shown as c, a, d, b: item a stands second, item b fourth.
    expect(scoreMarks({ a: 80, b: 0 }, 'cadb')).toEqual({ b: '80', d: '0' });
    expect(scoreMarks(undefined, 'cadb')).toEqual({});
    expect(scoreMarks(['a'], 'cadb')).toEqual({});
  });

  it('opens on the first item, marked as the one being scored, beside the pinned reference', () => {
    const tasks = setTasks().map((task) => ({ ...task, reference: { modality: 'text' as const, name: 'reference', text: 'Kaynak metin' } }));
    const out = renderToStaticMarkup(<Desk form={presetForm('multi_ref', { locale: 'tr' })} tasks={tasks} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain('Kaynak metin');
    expect(out.match(/type="range"/g)).toHaveLength(4);
    expect(out.match(/aria-current="true"/g)).toHaveLength(1);
    // On the stage too: the first item shown is marked, and no other.
    expect(out.match(/<figcaption class="[^"]*text-ink/g)).toHaveLength(1);
  });
});

describe('a phone', () => {
  it('keeps the answers to half the screen, hides the keyboard\'s help, and sizes undo and send for a thumb', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain('max-h-[45dvh]');
    expect(out).toMatch(/hover:text-ink pointer-coarse:hidden"><kbd[^>]*>\?<\/kbd>/);
    expect(out.match(/pointer-coarse:min-h-11/g)?.length).toBeGreaterThanOrEqual(2);
    expect(PHONE).toBe('(max-width: 639px)');
  });
});
