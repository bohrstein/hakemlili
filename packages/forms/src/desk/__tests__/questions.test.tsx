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
    const chosen = (out: string) => out.match(/aria-checked="true"[^>]*>(?:.(?!<\/button>))*?<span class="flex-1 text-center">([^<]+)<\/span>/)?.[1];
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
    expect(html).toMatch(/<output[^>]*><\/output>/);
    // Its keys, and its ends by name.
    expect(html).toContain('←');
    expect(html).toContain('→');
    expect(html).toContain('Çok kötü');
    expect(html).toContain('Çok iyi');
  });

  it('shows the answer as a number, 0 too', () => {
    expect(render(form, question, { value: 72 })).toMatch(/<output[^>]*>72<\/output>/);
    const zero = render(form, question, { value: 0 });
    expect(zero).toMatch(/<output[^>]*>0<\/output>/);
    expect(zero).toContain('value="0"');
    expect(zero).not.toContain('opacity-50 ');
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
    // Items a then c are named; shown as c, a, d, b they stand at places 2 and 1.
    const out = render(ranking, ranking.questions[0]!, { order: 'cadb', value: ['a', 'c'] });
    expect(pressed(out)).toEqual([['1', true, '2.'], ['2', true, '1.'], ['3', false, ''], ['4', false, '']]);
    expect(out).toContain('Sıradaki: 3.');
    expect(out).toContain('Baştan');
    const whole = render(ranking, ranking.questions[0]!, { order: 'cadb', value: ['a', 'c', 'b', 'd'] });
    expect(pressed(whole).map((p) => p[2])).toEqual(['2.', '1.', '4.', '3.']);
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

  it('are locked with the rest of the form', () => {
    expect(render(ranking, ranking.questions[0]!, { order: 'abcd', locked: true }).match(/disabled=""/g)).toHaveLength(4);
  });
});

describe('a score per item', () => {
  const form = presetForm('multi_ref', { locale: 'tr', size: 3 });
  const rows = (out: string) => [...out.matchAll(/<kbd[^>]*>(\d)<\/kbd><\/span><input type="range"[^>]*value="(\d+)"[^>]*><output[^>]*>(\d*)<\/output>/g)].map((m) => [m[1], m[2], m[3]]);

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
    expect(render(form, form.questions[0]!, { order: 'abc', locked: true }).match(/disabled=""/g)).toHaveLength(3);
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
