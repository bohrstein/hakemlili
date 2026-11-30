import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { keymap, presetForm, resolveForm, type FormDefinition, type Question } from '@hakemli/core';
import { QuestionView, namedWord, type QuestionProps } from '../questions';
import { deskStep, initialDesk } from '../state';
import { DESK_LABELS } from './labels';

const mapOf = (form: FormDefinition) => {
  const result = keymap(form);
  if (!result.ok) throw new Error('no keymap');
  return result.keymap;
};
const render = (form: FormDefinition, question: Question, over: Partial<QuestionProps> = {}) =>
  renderToStaticMarkup(
    <QuestionView
      question={question}
      value={undefined}
      keys={mapOf(form).questions.find((q) => q.question === question.key)}
      focused={false}
      typing={false}
      missing={false}
      flipped={false}
      locked={false}
      labels={DESK_LABELS}
      dispatch={() => undefined}
      {...over}
    />,
  );

describe('QuestionView', () => {
  it('shows every option with its keys (rule 4)', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    const out = render(form, form.questions[0]!);
    for (const caps of ['←', '1', '→', '2', '↓', '3', '↑', '4']) expect(out).toContain(`>${caps}</kbd>`);
    expect(out.match(/role="radio"/g)).toHaveLength(4);
  });

  it('marks what was chosen, by position when the pair is shown the other way round', () => {
    const form = presetForm('ab', { locale: 'tr' });
    const q = form.questions[0]!;
    const chosen = (out: string) => out.match(/aria-checked="true"[^>]*>(?:.(?!<\/button>))*?<span class="min-w-0 flex-1 text-left leading-tight">([^<]+)<\/span>/)?.[1];
    expect(chosen(render(form, q, { value: 'a' }))).toBe('A');
    // b was chosen and b is on the left: the left option, "A", carries the mark.
    expect(chosen(render(form, q, { value: 'b', flipped: true }))).toBe('A');
  });

  it('shows a scale\'s values, its ends and the chosen value', () => {
    const form = presetForm('rating', { locale: 'tr' });
    const out = render(form, form.questions[0]!, { value: 4 });
    expect(out.match(/role="radio"/g)).toHaveLength(5);
    expect(out).toContain('aria-checked="true" aria-label="4"');
    expect(out).toContain('Çok kötü');
    expect(out).toContain('Çok iyi');
  });

  it('lights the pressed cell of a graded pair, mirrored back when the pair is flipped', () => {
    const form = presetForm('ab_graded', { locale: 'tr' });
    const q = form.questions[0]!;
    // Stored about the items: 2 on a flipped pair was pressed as 6.
    expect(render(form, q, { value: 2, flipped: false })).toContain('aria-checked="true" aria-label="2"');
    expect(render(form, q, { value: 2, flipped: true })).toContain('aria-checked="true" aria-label="6"');
    expect(render(form, q, { value: 2, flipped: true })).not.toContain('aria-checked="true" aria-label="2"');
  });

  it('lays choices out centred, each with its label left and its key cap at the right end, and a triangle for a tone', () => {
    const resolved = resolveForm({ preset: 'binary' }, { locale: 'tr' });
    if (!resolved.ok) throw new Error('form');
    const out = render(resolved.form, resolved.form.questions[0]!);
    expect(out).toContain('flex flex-wrap justify-center');
    expect(out).toContain('min-h-12 min-w-36 max-w-56');
    expect(out).toMatch(/<span class="min-w-0 flex-1 text-left leading-tight">[^<]+<\/span><span class="flex shrink-0 text-muted"><span[^>]*><kbd/);
    expect(out).toContain('data-tone="good"');
    expect(out).toContain('data-tone="bad"');
  });

  it('draws a scale as one joined bar, centred, with its ends under it and digits in mono', () => {
    const form = presetForm('rating', { locale: 'tr' });
    const out = render(form, form.questions[0]!, { value: 4 });
    expect(out).toContain('mx-auto flex w-full max-w-md');
    expect(out).toContain('first:rounded-l-lg last:rounded-r-lg');
    expect(out).toContain('not-first:-ml-px');
    expect(out).toContain('font-mono');
    expect(out).not.toContain('gap-1.5">' + '<button');
    expect(out.indexOf('Çok kötü')).toBeGreaterThan(out.lastIndexOf('role="radio"'));
  });

  it('draws a graded pair as seven squares, larger at the ends, with A, B and the equal label', () => {
    const form = presetForm('ab_graded', { locale: 'tr' });
    const out = render(form, form.questions[0]!, { value: 3, pair: true });
    expect(out.match(/role="radio"/g)).toHaveLength(7);
    const sizes = [...out.matchAll(/data-square="" style="width:(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes).toEqual([40, 35, 29, 24, 29, 35, 40]);
    expect(out).toContain('size-11');
    expect(out).toContain(`>${DESK_LABELS.media.a}</span>`);
    expect(out).toContain(`>${DESK_LABELS.media.b}</span>`);
    expect(out).toContain(`>${DESK_LABELS.equal}</span>`);
    expect(out.match(/<kbd/g)).toHaveLength(7);
    expect(out).toContain('pointer-coarse:hidden');
    expect(out).toContain('aria-checked="true" aria-label="3"');
    const q = form.questions[0]!;
    if (q.type !== 'scale') throw new Error('scale');
    expect(out).toContain(`aria-label="${q.minLabel}"`);
    expect(out).toContain(`aria-label="${q.maxLabel}"`);
  });

  it('leaves the item options to the foot bars and keeps tie and both bad as secondary buttons', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    const out = render(form, form.questions[0]!, { footed: true, value: 'tie' });
    expect(out).not.toContain('role="radio"');
    expect(out.match(/<button/g)).toHaveLength(2);
    expect(out).toContain('aria-pressed="true"');
    expect(out).toContain('>↓</kbd>');
    expect(out).toContain('>↑</kbd>');
    expect(out).not.toContain('>←</kbd>');
    expect(out).toContain('min-h-9');
  });

  it('shows nothing but the question for a set whose options are all items on the foot bars', () => {
    const form = presetForm('best_of_n', { locale: 'tr' });
    const out = render(form, form.questions[0]!, { footed: true });
    expect(out).not.toContain('<button');
    expect(out).toContain(form.questions[0]!.label);
  });

  it('shows a multi\'s letters, its free tags and a field to type more', () => {
    const resolved = resolveForm({ preset: 'tags', questions: [{ options: [{ key: 'hands', label: 'Eller' }] }] }, { locale: 'tr' });
    if (!resolved.ok) throw new Error('form');
    const out = render(resolved.form, resolved.form.questions[0]!, { value: ['hands', 'dudak senkronu'] });
    expect(out).toContain('>E</kbd>');
    expect(out).toContain('aria-pressed="true"');
    expect(out).toContain('dudak senkronu');
    expect(out).toContain(`aria-label="${DESK_LABELS.removeTag('dudak senkronu')}"`);
    expect(out).toContain(`placeholder="${DESK_LABELS.tagPlaceholder}"`);
  });

  it('says a refused answer is missing, and an optional question is optional', () => {
    const form = resolveForm({ preset: 'binary', questions: [{}, { type: 'text' }] }, { locale: 'tr' });
    if (!form.ok) throw new Error('form');
    expect(render(form.form, form.form.questions[0]!, { missing: true })).toContain(`role="alert" class="text-[0.75rem] text-bad">${DESK_LABELS.missing}`);
    expect(render(form.form, form.form.questions[1]!)).toContain(DESK_LABELS.optional);
  });

  it('shows the answer an undo brings back', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const context = { form, tasks: 2, now: 1000, flipped: false };
    let state = initialDesk(form, 0);
    state = deskStep(state, { kind: 'answer', question: 'verdict', option: 'bad' }, context).state;
    state = deskStep(state, { kind: 'undo' }, context).state;
    const out = render(form, form.questions[0]!, { value: state.answers[state.index]?.verdict });
    expect(out).toMatch(/aria-checked="true"[^]*?Kötü/);
  });
});

describe('a slider question', () => {
  const form = presetForm('slider', { locale: 'tr' });
  const question = form.questions[0] as Question;

  it('waits at its middle, dimmed and with no number, until it is answered', () => {
    const html = render(form, question);
    expect(html).toContain('type="range"');
    expect(html).toContain('min="0"');
    expect(html).toContain('max="100"');
    expect(html).toContain('value="50"');
    expect(html).toContain('opacity-50');
    expect(html).toMatch(/data-number-field="true"[^>]*value=""/);
    // Its keys, and its ends by name.
    expect(html).toContain('←');
    expect(html).toContain('→');
    expect(html).toContain('Çok kötü');
    expect(html).toContain('Çok iyi');
  });

  it('shows the answer as a number, 0 too', () => {
    expect(render(form, question, { value: 72 })).toMatch(/data-number-field="true"[^>]*value="72"/);
    const zero = render(form, question, { value: 0 });
    expect(zero).toMatch(/data-number-field="true"[^>]*value="0"/);
    expect(zero).toContain('value="0"');
    expect(zero).not.toMatch(/ opacity-50" value/);
  });
});

describe('a set\'s pick', () => {
  const form = presetForm('best_of_n', { locale: 'tr' });
  const question = form.questions[0] as Question;
  const checked = (html: string) => [...html.matchAll(/aria-checked="(true|false)"/g)].map((match) => match[1] === 'true');

  it('offers each place by its number and digit, and marks the place where the picked item is shown', () => {
    const html = render(form, question, { value: 'a', order: 'cadb' });
    for (const digit of ['1', '2', '3', '4']) expect(html).toContain(`>${digit}</`);
    // Item a is shown second.
    expect(checked(html)).toEqual([false, true, false, false]);
    expect(checked(render(form, question, { value: 'b', order: 'cadb' }))).toEqual([false, false, false, true]);
    expect(checked(render(form, question, { order: 'cadb' }))).toEqual([false, false, false, false]);
  });
});

describe('a ranking and a best-worst', () => {
  const ranking = presetForm('ranking', { locale: 'tr' });
  const ends = presetForm('best_worst', { locale: 'tr' });
  const pressed = (out: string) => [...out.matchAll(/aria-pressed="(true|false)"[^>]*>(?:<span[^>]*><kbd[^>]*>(\d)<\/kbd><\/span>)<span[^>]*>([^<]*)</g)].map((m) => [m[2], m[1] === 'true', m[3]]);

  it('offer one target per place, each under its digit, and say what the next press names', () => {
    const out = render(ranking, ranking.questions[0]!, { order: 'cadb' });
    expect(pressed(out)).toEqual([['1', false, ''], ['2', false, ''], ['3', false, ''], ['4', false, '']]);
    expect(out).toContain('Sıradaki: 1.');
    expect(out).not.toContain('Baştan');
    expect(render(ends, ends.questions[0]!, { order: 'cadb' })).toContain('Sıradaki: En iyi');
  });

  it('show each named item\'s place where it is shown, and what comes next', () => {
    // Items a then c are named; shown as c, a, d, b they stand at places 2 and 1. A ranking lists the named ones first,
    // in the order given (the best on the left), each under its own number, and the others after them.
    const out = render(ranking, ranking.questions[0]!, { order: 'cadb', value: ['a', 'c'] });
    expect(pressed(out)).toEqual([['2', true, '1.'], ['1', true, '2.'], ['3', false, ''], ['4', false, '']]);
    expect(out).toContain('Sıradaki: 3.');
    expect(out).toContain('Baştan');
    const whole = render(ranking, ranking.questions[0]!, { order: 'cadb', value: ['a', 'c', 'b', 'd'] });
    expect(pressed(whole).map((p) => [p[0], p[2]])).toEqual([['2', '1.'], ['1', '2.'], ['4', '3.'], ['3', '4.']]);
    expect(whole).not.toContain('Sıradaki');
  });

  it('show a best-worst\'s two ends by the names the form gives them', () => {
    const out = render(ends, ends.questions[0]!, { order: 'cadb', value: ['d'] });
    expect(pressed(out)).toEqual([['1', false, ''], ['2', false, ''], ['3', true, 'En iyi'], ['4', false, '']]);
    expect(out).toContain('Sıradaki: En kötü');
    expect(pressed(render(ends, ends.questions[0]!, { order: 'cadb', value: ['d', 'c'] }))[0]).toEqual(['1', true, 'En kötü']);
    expect(namedWord(ends.questions[0] as never, 1, DESK_LABELS)).toBe('En kötü');
    expect(namedWord(ranking.questions[0] as never, 2, DESK_LABELS)).toBe('3.');
  });

  it('offer the confirm only once the answer is whole, with the Enter key cap (D-049)', () => {
    for (const [form, half, full] of [[ranking, ['a', 'c'], ['a', 'c', 'b', 'd']], [ends, ['d'], ['d', 'c']]] as const) {
      expect(render(form, form.questions[0]!, { order: 'cadb' })).not.toContain('Tamam');
      expect(render(form, form.questions[0]!, { order: 'cadb', value: [...half] })).not.toContain('Tamam');
      const out = render(form, form.questions[0]!, { order: 'cadb', value: [...full] });
      expect(out).toMatch(/Tamam<kbd[^>]*>Enter<\/kbd>/);
    }
    // The key cap is left out on touch, the button stays; locked, it is disabled.
    expect(render(ranking, ranking.questions[0]!, { order: 'abcd', value: ['a', 'b', 'c', 'd'] })).toContain('pointer-coarse:hidden">Enter');
    expect(render(ranking, ranking.questions[0]!, { order: 'abcd', value: ['a', 'b', 'c', 'd'], locked: true }).match(/disabled=""/g)).toHaveLength(6);
  });

  it('make only a ranking\'s named targets movable', () => {
    const marks = (out: string) => [...out.matchAll(/data-rank-target="(\w)"/g)].map((m) => m[1]);
    expect(marks(render(ranking, ranking.questions[0]!, { order: 'cadb' }))).toEqual([]);
    // Named first, in the order given: item a is at place b, item c at place a.
    expect(marks(render(ranking, ranking.questions[0]!, { order: 'cadb', value: ['a', 'c'] }))).toEqual(['b', 'a']);
    expect(marks(render(ends, ends.questions[0]!, { order: 'cadb', value: ['d', 'c'] }))).toEqual([]);
    expect(render(ranking, ranking.questions[0]!, { order: 'cadb', value: ['a'] })).toContain('touch-pan-y');
  });

  it('are locked with the rest of the form', () => {
    expect(render(ranking, ranking.questions[0]!, { order: 'abcd', locked: true }).match(/disabled=""/g)).toHaveLength(4);
  });
});

describe('a slider\'s number field and step buttons', () => {
  const form = presetForm('slider', { locale: 'tr' });
  const question = form.questions[0] as Question;
  const buttons = (out: string) => [...out.matchAll(/<button type="button" aria-label="([^"]+)"([^>]*)>/g)].map((m) => [m[1], m[2]]);

  it('has a text field with a numeric keyboard, named by the question, and a button each side of the range', () => {
    const out = render(form, question, { value: 72 });
    expect(out).toMatch(/<input type="text" inputMode="numeric"[^>]*data-number-field="true"[^>]*aria-label="[^"]+"/);
    expect(out).toContain(`aria-label="${question.label}"`);
    expect(buttons(out).map(([name]) => name)).toEqual(['Azalt', 'Artır']);
    // The order on screen: down, the range, up, the number.
    expect(out.indexOf('Azalt')).toBeLessThan(out.indexOf('type="range"'));
    expect(out.indexOf('type="range"')).toBeLessThan(out.indexOf('Artır'));
    expect(out.indexOf('Artır')).toBeLessThan(out.indexOf('data-number-field'));
    expect(out).toContain('pointer-coarse:size-11');
    expect(out).not.toContain('aria-invalid');
  });

  it('is empty while untouched, and the field and buttons are disabled while locked', () => {
    expect(render(form, question, { locked: true })).toMatch(/data-number-field="true"[^>]*disabled=""/);
    expect(buttons(render(form, question, { locked: true })).every(([, rest]) => rest?.includes('disabled=""'))).toBe(true);
    expect(buttons(render(form, question)).some(([, rest]) => rest?.includes('disabled=""'))).toBe(false);
  });

  it('offers the same on each row of a score per item, named by the item', () => {
    const multi = presetForm('multi_ref', { locale: 'tr', size: 3 });
    const out = render(multi, multi.questions[0]!, { order: 'abc' });
    expect(out.match(/data-number-field="true"/g)).toHaveLength(3);
    expect(buttons(out).map(([name]) => name)).toEqual(['Azalt', 'Artır', 'Azalt', 'Artır', 'Azalt', 'Artır']);
    expect(out).toContain('aria-label="2. öğenin puanı"');
    // Each field says which row it is in, so the focus can follow the row Enter moves to.
    expect([...out.matchAll(/data-place="(\w)"/g)].map((m) => m[1])).toEqual(['a', 'b', 'c']);
  });
});

describe('a score per item', () => {
  const form = presetForm('multi_ref', { locale: 'tr', size: 3 });
  const rows = (out: string) => [...out.matchAll(/<kbd[^>]*>(\d)<\/kbd><\/span>[^]*?<input type="range"[^>]*value="(\d+)"[^>]*>[^]*?data-number-field="true"[^>]*value="(\d*)"/g)].map((m) => [m[1], m[2], m[3]]);

  it('offers a slider per place under its digit, each waiting at the middle with no number', () => {
    const out = render(form, form.questions[0]!, { order: 'cab', item: 'a' });
    expect(rows(out)).toEqual([['1', '50', ''], ['2', '50', ''], ['3', '50', '']]);
    expect(out.match(/aria-current="true"/g)).toHaveLength(1);
    expect(out).toContain(form.questions[0]?.type === 'multi_slider' ? form.questions[0].maxLabel : '');
  });

  it('shows each item\'s score at the place it is shown, and marks the one being scored', () => {
    // Shown as c, a, b: item c is first, item b third.
    const out = render(form, form.questions[0]!, { order: 'cab', item: 'c', value: { c: 80, b: 0 } });
    expect(rows(out)).toEqual([['1', '80', '80'], ['2', '50', ''], ['3', '0', '0']]);
    expect(out).toMatch(/border-mark[^>]*><span[^>]*><kbd[^>]*>3<\/kbd>/);
  });

  it('is locked with the rest of the form', () => {
    expect(render(form, form.questions[0]!, { order: 'abc', locked: true }).match(/disabled=""/g)).toHaveLength(12);
  });
});

describe('on a touch screen', () => {
  it('leaves out the keys that give an answer, and keeps a place\'s number, which names the item there', () => {
    const tie = presetForm('ab_tie', { locale: 'tr' });
    expect(render(tie, tie.questions[0]!)).toMatch(/<span aria-hidden="true" class="flex shrink-0 gap-1 pointer-coarse:hidden">/);
    const ranking = presetForm('ranking', { locale: 'tr' });
    const named = render(ranking, ranking.questions[0]!, { order: 'abcd' });
    expect(named).not.toContain('pointer-coarse:hidden"><kbd');
    expect(named.match(/class="flex shrink-0 gap-1"><kbd/g)).toHaveLength(4);
    const scores = presetForm('multi_ref', { locale: 'tr', size: 3 });
    expect(render(scores, scores.questions[0]!, { order: 'abc', item: 'a' }).match(/class="flex shrink-0 gap-1"><kbd/g)).toHaveLength(3);
  });

  it('names each target of a ranking by its place, for a screen reader, before anything is named on it', () => {
    const ranking = presetForm('ranking', { locale: 'tr' });
    const out = render(ranking, ranking.questions[0]!, { order: 'abcd' });
    for (const place of [1, 2, 3, 4]) expect(out).toContain(`aria-label="${place}. öğe"`);
  });
});
