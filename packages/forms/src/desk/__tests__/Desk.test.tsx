import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PRESET_KEYS, PRESETS, presetForm } from '@hakemli/core';
import { Confirmation, Desk, PHONE, namedMarks, scoreMarks, shownItems, shownOrder, type DeskTask } from '../Desk';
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

describe('the strip, the countdown and the confirmation', () => {
  const long = 'Uzun bir istem. '.repeat(80);
  const withInputs = (): DeskTask[] => [
    {
      id: 't1',
      items: { a: video('a.mp4'), b: video('b.mp4') },
      inputs: [
        { modality: 'text', name: 'prompt', role: 'prompt', text: long },
        { modality: 'image', name: 'first_frame', role: 'first_frame', src: '/media/first.jpg' },
      ],
      fields: [{ label: 'Dil', value: 'tr' }],
    },
  ];

  it('puts the whole input and the fields in one strip above the items, cut nowhere', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={withInputs()} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain(long.trim());
    expect(out).not.toContain('line-clamp');
    // A strip with a maximum height that scrolls inside, and the fields as chips at every width.
    expect(out).toMatch(/max-h-24[^"]*overflow-y-auto|overflow-y-auto[^"]*max-h-24/);
    expect(out).toContain('<dt class="text-muted">Dil</dt><dd class="text-ink">tr</dd>');
    expect(out).not.toContain('@3xl:flex');
    expect(out).toContain('src="/media/first.jpg"');
    expect(out.indexOf(`aria-label="${DESK_LABELS.media.inputs}"`)).toBeLessThan(out.indexOf('/media/a.mp4'));
  });

  it('shows the seconds left on each answer target in place of its key cap while the lock lasts', () => {
    const base = presetForm('ab_tie', { locale: 'tr' });
    const form = { ...base, behaviour: { ...base.behaviour, minViewMs: 4000 } };
    const out = renderToStaticMarkup(<Desk form={form} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain('>4 sn<');
    expect(out).toContain(DESK_LABELS.locked);
    expect(out).toContain('aria-live="polite"');
    expect(out).not.toContain(DESK_LABELS.unlocked);
  });

  it('fills the lock bar with a CSS animation over the minimum view time, and draws none without a lock', () => {
    const base = presetForm('ab_tie', { locale: 'tr' });
    const locked = renderToStaticMarkup(<Desk form={{ ...base, behaviour: { ...base.behaviour, minViewMs: 4000 } }} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(locked).toContain('data-lock-bar');
    expect(locked).toContain('animation:lock-fill 4000ms linear both');
    const free = renderToStaticMarkup(<Desk form={{ ...base, behaviour: { ...base.behaviour, minViewMs: 0 } }} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(free).not.toContain('data-lock-bar');
  });

  it('shows the key caps again when nothing is locked', () => {
    const base = presetForm('ab_tie', { locale: 'tr' });
    const out = renderToStaticMarkup(<Desk form={{ ...base, behaviour: { ...base.behaviour, minViewMs: 0 } }} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(out).not.toContain(' sn<');
  });

  it('confirms what was chosen with a way back, a key on a keyboard and a button on touch', () => {
    const out = renderToStaticMarkup(<Confirmation text={DESK_LABELS.chosen('A')} labels={DESK_LABELS} onUndo={() => undefined} />);
    expect(out).toContain('A seçildi');
    expect(out).toContain(`>U</kbd> ${DESK_LABELS.undo}`);
    expect(out).toContain('<button');
    expect(out).toContain('pointer-coarse:min-h-11');
  });
});

describe('the items as targets', () => {
  const image = (name: string) => ({ modality: 'image' as const, name, src: `/media/${name}` });
  const feet = (out: string) => out.match(/<button[^>]*data-foot[^>]*>/g) ?? [];

  it('puts a foot bar on each card of a pair with its key cap and the words', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(feet(out)).toHaveLength(2);
    expect(out).toContain(`aria-label="${DESK_LABELS.pickItem('A')}"`);
    expect(out).toContain(`aria-label="${DESK_LABELS.pickItem('B')}"`);
    expect(out).toContain(`<kbd`);
    expect(out).toContain('←');
    expect(out).toContain('→');
    expect(out.match(new RegExp(`<span>${DESK_LABELS.pick}</span>`, 'g'))).toHaveLength(2);
    // Targets are at least 44 px on a phone and on touch; the name never carries a variant.
    expect(feet(out)[0]).toBeDefined();
    expect(out).toContain('min-h-11');
  });

  it('keeps the left card A and the right B when the pair is shown the other way round', () => {
    const flipped = tasks(true).map((task) => ({ ...task, flipped: true }));
    const out = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={flipped} labels={DESK_LABELS} mode="preview" />);
    // The left place shows item b's file and still carries the first place's bar.
    expect(out.indexOf('/media/b.mp4')).toBeLessThan(out.indexOf('/media/a.mp4'));
    expect(out.indexOf(DESK_LABELS.pickItem('A'))).toBeLessThan(out.indexOf(DESK_LABELS.pickItem('B')));
    expect(out.indexOf(DESK_LABELS.pickItem('A'))).toBeLessThan(out.indexOf('/media/a.mp4'));
  });

  it('makes the bars the radios of a group named by the question, the chosen card outlined and saying so', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    // Not chosen yet: both unchecked, the plain words.
    const fresh = renderToStaticMarkup(<Desk form={form} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(fresh).toContain(`role="radiogroup" aria-label="${form.questions[0]!.label}"`);
    expect(feet(fresh).every((bar) => bar.includes('role="radio"'))).toBe(true);
    expect(feet(fresh).filter((bar) => bar.includes('aria-checked="false"'))).toHaveLength(2);
    expect(fresh).not.toContain(`<span>${DESK_LABELS.selected}</span>`);
    // The duplicate A/B options are gone from the panel; tie and both bad stay.
    expect(fresh.match(/role="radio"/g)).toHaveLength(2);
    expect(fresh).toContain('>↓</kbd>');
    expect(fresh).toContain('>↑</kbd>');
  });

  it('leaves a set\'s numbered options to the bars and keeps the question label in the panel', () => {
    const form = presetForm('best_of_n', { locale: 'tr' });
    const out = renderToStaticMarkup(<Desk form={form} tasks={setTasks()} labels={DESK_LABELS} mode="preview" />);
    expect(out.match(/role="radio"/g)).toHaveLength(4);
    expect(out).toContain(form.questions[0]!.label);
  });

  it('answers each criterion in its own A, tie, B row and leaves the cards without a bar (ab_criteria)', () => {
    const form = presetForm('ab_criteria', { locale: 'tr' });
    const images: DeskTask[] = [{ id: 'i1', items: { a: image('a.jpg'), b: image('b.jpg') } }];
    const out = renderToStaticMarkup(<Desk form={form} tasks={images} labels={DESK_LABELS} mode="preview" />);
    expect(feet(out)).toHaveLength(0);
    expect(out).not.toContain('@xl:cursor-pointer');
    expect(out).not.toContain(DESK_LABELS.pickItem('A'));
    // The cards keep their A and B captions; every criterion is a radiogroup of three, A left, tie, B right.
    expect(out).toContain(`<span>${DESK_LABELS.media.a}</span>`);
    expect(out.match(/role="radio"/g)).toHaveLength(9);
    for (const question of form.questions) {
      const at = out.indexOf(`role="radiogroup" aria-label="${question.label}"`);
      expect(at, question.key).toBeGreaterThan(-1);
      const row = out.slice(at, out.indexOf('</div>', at));
      const labels = (question.type === 'choice' ? question.options : []).map((o) => [o.key, o.label] as const);
      const at3 = (key: string) => row.indexOf(`>${labels.find(([k]) => k === key)?.[1]}<`);
      expect(at3('a')).toBeGreaterThan(-1);
      expect(at3('a')).toBeLessThan(at3('tie'));
      expect(at3('tie')).toBeLessThan(at3('b'));
    }
    // Keys as the keymap gives them.
    expect(out).toContain('>←</kbd>');
    expect(out).toContain('>→</kbd>');
    // A flipped pair keeps the same row: A is still the left place.
    const flipped = renderToStaticMarkup(<Desk form={form} tasks={images.map((t) => ({ ...t, flipped: true }))} labels={DESK_LABELS} mode="preview" />);
    expect(flipped.indexOf('/media/b.jpg')).toBeLessThan(flipped.indexOf('/media/a.jpg'));
    expect(flipped.match(/role="radio"/g)).toHaveLength(9);
  });

  it('flows several questions as a centred wrap of halves', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('rubric', { locale: 'tr' })} tasks={tasks(false)} labels={DESK_LABELS} mode="preview" />);
    expect(out).toContain('max-w-5xl flex-wrap justify-center');
    expect(out).toContain('@5xl:basis-[calc(50%-0.25rem)]');
    expect(out).not.toContain('@5xl:grid-cols-2');
  });

  it('numbers a set\'s bars with the keys that pick them', () => {
    const out = renderToStaticMarkup(<Desk form={presetForm('best_of_n', { locale: 'tr' })} tasks={setTasks()} labels={DESK_LABELS} mode="preview" />);
    expect(feet(out)).toHaveLength(4);
    for (const n of ['1', '2', '3', '4']) expect(out).toContain(`aria-label="${DESK_LABELS.pickItem(n)}"`);
  });

  it('counts the seconds down on the bar while answers are locked', () => {
    const base = presetForm('ab_tie', { locale: 'tr' });
    const form = { ...base, behaviour: { ...base.behaviour, minViewMs: 4000 } };
    const out = renderToStaticMarkup(<Desk form={form} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(out.match(/<button[^>]*data-foot[^>]*aria-disabled="true"/g) ?? out.match(/<button[^>]*aria-disabled="true"[^>]*data-foot/g)).toHaveLength(2);
    expect(out.match(/tabular-nums">4 sn<\/span><span>Bunu seç<\/span><\/button>/g)).toHaveLength(2);
  });

  it('is a target only for a pair or a set, and only with a question about the items', () => {
    expect(feet(renderToStaticMarkup(<Desk form={presetForm('binary', { locale: 'tr' })} tasks={tasks(false)} labels={DESK_LABELS} mode="preview" />))).toHaveLength(0);
    expect(feet(renderToStaticMarkup(<Desk form={presetForm('rating', { locale: 'tr' })} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />))).toHaveLength(0);
  });

  it('makes the whole card of an image a target and leaves video, audio and text to their bar', () => {
    const images: DeskTask[] = [{ id: 'i1', items: { a: image('a.jpg'), b: image('b.jpg') } }];
    const out = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={images} labels={DESK_LABELS} mode="preview" />);
    expect(out.match(/@xl:cursor-pointer/g)).toHaveLength(2);
    expect(out).not.toContain('cursor-zoom-in');
    const videos = renderToStaticMarkup(<Desk form={presetForm('ab_tie', { locale: 'tr' })} tasks={tasks(true)} labels={DESK_LABELS} mode="preview" />);
    expect(videos).not.toContain('@xl:cursor-pointer');
    expect(feet(videos)).toHaveLength(2);
  });
});
