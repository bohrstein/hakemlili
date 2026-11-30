import { describe, expect, it } from 'vitest';
import { MANY_QUESTIONS, estimateSeconds, formWarnings, keysPerTask } from '../estimate';
import { companion, presetForm } from '../presets';
import { resolveForm } from '../resolve';
import { PRESET_KEYS, type FormDefinition } from '../schema';

const preset = (key: (typeof PRESET_KEYS)[number], layout?: 'single' | 'pair') => presetForm(key, { locale: 'tr', ...(layout ? { layout } : {}) });
const resolved = (input: unknown): FormDefinition => {
  const result = resolveForm(input, { locale: 'tr' });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.form;
};

describe('estimateSeconds', () => {
  it('starts from each preset\'s default, which every preset has', () => {
    for (const key of PRESET_KEYS) expect(estimateSeconds(preset(key)), key).toBeGreaterThan(0);
    expect(estimateSeconds(preset('binary'))).toBe(15);
    // The A/B figure of the worked example in money.md.
    expect(estimateSeconds(preset('ab_tie'))).toBe(30);
    expect(estimateSeconds(preset('real_or_generated', 'pair'))).toBe(25);
  });

  it('adds time for each further criterion and each companion', () => {
    expect(estimateSeconds(preset('rubric'))).toBe(15 + 2 * 8);
    const review = { ...preset('binary'), questions: [...preset('binary').questions, companion('tags', 'tr'), companion('comment', 'tr')] };
    expect(estimateSeconds(review)).toBe(15 + 3 + 5);
    const mustComment = { ...review, questions: [review.questions[0]!, { ...companion('comment', 'tr'), required: true }] };
    expect(estimateSeconds(mustComment)).toBe(15 + 20);
  });

  it('never estimates less than the time the answers stay locked', () => {
    expect(estimateSeconds({ ...preset('classify'), behaviour: { minViewMs: 20_000, autoAdvance: true, allowSkip: false } })).toBe(22);
  });
});

describe('keysPerTask', () => {
  it('is one key for a single required choice or scale, which also submits', () => {
    expect(keysPerTask(preset('binary'))).toBe(1);
    // A slider has no last key of its own: one arrow places it, Enter sends it.
    expect(keysPerTask(preset('slider'))).toBe(2);
    expect(keysPerTask(preset('ab_tie'))).toBe(1);
    expect(keysPerTask(preset('ab_graded'))).toBe(1);
  });

  it('counts one key per criterion', () => {
    expect(keysPerTask(preset('rubric'))).toBe(3);
    expect(keysPerTask(preset('checklist'))).toBe(3);
  });

  it('adds a submit key when the last question does not submit by itself', () => {
    expect(keysPerTask(resolved({ preset: 'binary', questions: [{}, { type: 'multi' }, { type: 'text' }] }))).toBe(2);
    // Enter into the field, Ctrl+Enter out of it, then submit; the words are not counted.
    expect(keysPerTask(preset('comment'))).toBe(3);
    expect(keysPerTask(preset('tags'))).toBe(2);
  });
});

describe('formWarnings', () => {
  it('warns about more than five questions and about a form with nothing to answer', () => {
    const criteria = Array.from({ length: MANY_QUESTIONS + 1 }, (_, i) => ({ key: `c${i}`, label: `C${i}` }));
    expect(formWarnings(resolved({ preset: 'rubric', questions: criteria }))).toEqual(['many_questions']);
    expect(formWarnings(resolved({ preset: 'comment', questions: [{ required: false }] }))).toEqual(['nothing_required']);
    expect(formWarnings(preset('ab_tie'))).toEqual([]);
  });
});

describe('a set\'s time', () => {
  it('grows with the items it shows', () => {
    const seconds = (size: number) => estimateSeconds(presetForm('best_of_n', { locale: 'tr', size }));
    expect(seconds(3)).toBe(35);
    expect(seconds(4)).toBe(43);
    expect(seconds(8)).toBe(75);
    expect(keysPerTask(presetForm('best_of_n', { locale: 'tr' }))).toBe(1);
  });
});

describe('a ranking and a best-worst', () => {
  it('take a key less than the items to rank, and two for the two ends, then the Enter that confirms (D-049)', () => {
    expect(keysPerTask(presetForm('ranking', { locale: 'tr', size: 3 }))).toBe(3);
    expect(keysPerTask(presetForm('ranking', { locale: 'tr', size: 8 }))).toBe(8);
    expect(keysPerTask(presetForm('best_worst', { locale: 'tr', size: 3 }))).toBe(3);
    expect(keysPerTask(presetForm('best_worst', { locale: 'tr', size: 8 }))).toBe(3);
    // With a comment after it, the Enter goes on to the comment and the comment's own send is one key more.
    const withComment = presetForm('ranking', { locale: 'tr', size: 4 });
    expect(keysPerTask({ ...withComment, questions: [...withComment.questions, companion('comment', 'tr')] })).toBe(5);
  });

  it('cost more the more items there are, a ranking more than its two ends', () => {
    const seconds = (key: 'ranking' | 'best_worst', size: number) => estimateSeconds(presetForm(key, { locale: 'tr', size }));
    expect([seconds('ranking', 3), seconds('ranking', 4), seconds('ranking', 8)]).toEqual([45, 57, 105]);
    expect([seconds('best_worst', 3), seconds('best_worst', 4), seconds('best_worst', 8)]).toEqual([40, 48, 80]);
  });
});

describe('a score per item', () => {
  it('takes two keys an item, the last Enter sending, and costs more with every item', () => {
    expect(keysPerTask(presetForm('multi_ref', { locale: 'tr', size: 3 }))).toBe(6);
    expect(keysPerTask(presetForm('multi_ref', { locale: 'tr', size: 4 }))).toBe(8);
    const seconds = (size: number) => estimateSeconds(presetForm('multi_ref', { locale: 'tr', size }));
    expect([seconds(3), seconds(4), seconds(8)]).toEqual([60, 75, 135]);
  });
});
