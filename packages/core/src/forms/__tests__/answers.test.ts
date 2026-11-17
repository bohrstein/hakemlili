import { describe, expect, it } from 'vitest';
import { validateAnswers } from '../answers';
import { checkForm } from '../resolve';
import type { FormDefinition } from '../schema';

const form = (questions: unknown[]): FormDefinition => {
  const result = checkForm({ version: 1, preset: 'binary', layout: 'single', questions });
  if (result.ok) return result.form;
  // The answer rules do not care about the preset; build the form without its rules.
  return { version: 1, preset: 'binary', layout: 'single', show: { inputs: 'all', fields: [] }, behaviour: { minViewMs: 0, autoAdvance: true, allowSkip: false }, questions } as FormDefinition;
};

const verdict = { key: 'verdict', label: 'V', type: 'choice', required: true, options: [{ key: 'good', label: 'G' }, { key: 'bad', label: 'B' }] };
const score = { key: 'score', label: 'S', type: 'scale', required: true, min: 1, max: 5 };
const note = { key: 'note', label: 'N', type: 'text', required: false, maxLength: 10, multiline: true };
const labels = { key: 'labels', label: 'L', type: 'multi', required: false, allowCustom: false, options: [{ key: 'hands', label: 'H' }, { key: 'face', label: 'F' }, { key: 'sound', label: 'S' }], min: 1, max: 2 };
const tags = { key: 'tags', label: 'T', type: 'multi', required: false, allowCustom: true, options: [] };

const problems = (f: FormDefinition, answers: unknown) => {
  const result = validateAnswers(f, answers);
  return result.ok ? [] : result.problems;
};

describe('validateAnswers', () => {
  it('asks for every required question and lets an optional one be left out or blank', () => {
    const f = form([verdict, note]);
    expect(problems(f, {})).toEqual([{ question: 'verdict', code: 'required' }]);
    expect(validateAnswers(f, { verdict: 'good', note: '   ' })).toEqual({ ok: true, answers: { verdict: 'good' } });
  });

  it('takes a choice only as one of its option keys', () => {
    const f = form([verdict]);
    expect(problems(f, { verdict: 'meh' })).toEqual([{ question: 'verdict', code: 'unknown_option' }]);
    expect(problems(f, { verdict: 1 })).toEqual([{ question: 'verdict', code: 'wrong_type' }]);
  });

  it('takes a scale as a whole number in its range', () => {
    const f = form([score]);
    expect(validateAnswers(f, { score: 5 }).ok).toBe(true);
    expect(problems(f, { score: 6 })).toEqual([{ question: 'score', code: 'out_of_range' }]);
    expect(problems(f, { score: 0 })).toEqual([{ question: 'score', code: 'out_of_range' }]);
    expect(problems(f, { score: 2.5 })).toEqual([{ question: 'score', code: 'wrong_type' }]);
    expect(problems(f, { score: '3' })).toEqual([{ question: 'score', code: 'wrong_type' }]);
  });

  it('takes a text up to its length', () => {
    const f = form([verdict, note]);
    expect(problems(f, { verdict: 'good', note: 'x'.repeat(11) })).toEqual([{ question: 'note', code: 'too_long' }]);
    expect(problems(f, { verdict: 'good', note: ['x'] })).toEqual([{ question: 'note', code: 'wrong_type' }]);
  });

  it('takes a multi as listed options, within its bounds, each once', () => {
    const f = form([verdict, labels]);
    expect(validateAnswers(f, { verdict: 'good', labels: ['hands'] }).ok).toBe(true);
    expect(problems(f, { verdict: 'good', labels: ['hands', 'face', 'sound'] })).toEqual([{ question: 'labels', code: 'too_many' }]);
    expect(problems(f, { verdict: 'good', labels: ['hands', 'hands'] })).toEqual([{ question: 'labels', code: 'duplicate' }]);
    expect(problems(f, { verdict: 'good', labels: ['tail'] })).toEqual([{ question: 'labels', code: 'unknown_option' }]);
    expect(problems(f, { verdict: 'good', labels: 'hands' })).toEqual([{ question: 'labels', code: 'wrong_type' }]);
  });

  it('tidies free tags the way the old Review Desk did, and refuses one that is too long', () => {
    const f = form([verdict, tags]);
    expect(validateAnswers(f, { verdict: 'good', tags: [' Lip  Sync ', 'lip sync', ''] })).toEqual({ ok: false, problems: [{ question: 'tags', code: 'duplicate' }] });
    expect(validateAnswers(f, { verdict: 'good', tags: [' Lip  Sync ', '   '] })).toEqual({ ok: true, answers: { verdict: 'good', tags: ['lip sync'] } });
    expect(problems(f, { verdict: 'good', tags: ['x'.repeat(61)] })).toEqual([{ question: 'tags', code: 'too_long' }]);
  });

  it('refuses an answer to a question the form does not have, and answers that are not a map', () => {
    expect(problems(form([verdict]), { verdict: 'good', mood: 'fine' })).toEqual([{ question: 'mood', code: 'unknown_question' }]);
    expect(problems(form([verdict]), ['good'])).toEqual([{ question: '', code: 'wrong_type' }]);
  });

  it('treats a required multi whose tags were all blank as unanswered', () => {
    const f = form([{ ...tags, required: true }]);
    expect(problems(f, { tags: ['  '] })).toEqual([{ question: 'tags', code: 'required' }]);
  });
});

describe('a slider\'s answer', () => {
  const slider = { key: 'score', label: 'S', type: 'slider', required: true, min: 0, max: 100 };

  it('is a whole number from 0 to 100, and 0 is an answer', () => {
    const f = form([slider]);
    for (const value of [0, 1, 50, 100]) expect(validateAnswers(f, { score: value })).toEqual({ ok: true, answers: { score: value } });
    expect(problems(f, { score: 101 })).toEqual([{ question: 'score', code: 'out_of_range' }]);
    expect(problems(f, { score: -1 })).toEqual([{ question: 'score', code: 'out_of_range' }]);
    expect(problems(f, { score: 50.5 })).toEqual([{ question: 'score', code: 'wrong_type' }]);
    expect(problems(f, { score: '50' })).toEqual([{ question: 'score', code: 'wrong_type' }]);
    expect(problems(f, {})).toEqual([{ question: 'score', code: 'required' }]);
  });
});

describe('a ranking\'s and a best-worst\'s answer', () => {
  const set = (question: Record<string, unknown>, size = 4): FormDefinition =>
    ({ version: 1, preset: 'ranking', layout: 'set', size, show: { inputs: 'all', fields: [] }, behaviour: { minViewMs: 0, autoAdvance: true, allowSkip: false }, questions: [{ required: true, ...question }] }) as unknown as FormDefinition;
  const rank = set({ key: 'order', label: 'O', type: 'rank' });
  const ends = set({ key: 'ends', label: 'E', type: 'best_worst', bestLabel: 'B', worstLabel: 'W' });

  it('is every item of the set once, the best first', () => {
    expect(validateAnswers(rank, { order: ['c', 'a', 'd', 'b'] })).toEqual({ ok: true, answers: { order: ['c', 'a', 'd', 'b'] } });
    expect(problems(rank, { order: ['c', 'a', 'd'] })).toEqual([{ question: 'order', code: 'too_few' }]);
    expect(problems(rank, { order: ['c', 'a', 'd', 'c'] })).toEqual([{ question: 'order', code: 'duplicate' }]);
    // The set shows four items: there is no fifth to name.
    expect(problems(rank, { order: ['a', 'b', 'c', 'e'] })).toEqual([{ question: 'order', code: 'unknown_option' }]);
    expect(problems(rank, { order: 'cadb' })).toEqual([{ question: 'order', code: 'wrong_type' }]);
    expect(problems(rank, { order: ['c', 1, 'd', 'b'] })).toEqual([{ question: 'order', code: 'wrong_type' }]);
    expect(problems(rank, { order: [] })).toEqual([{ question: 'order', code: 'required' }]);
    expect(validateAnswers(set({ key: 'order', label: 'O', type: 'rank' }, 3), { order: ['b', 'c', 'a'] }).ok).toBe(true);
  });

  it('is two of the set\'s items, the best and then the worst', () => {
    expect(validateAnswers(ends, { ends: ['d', 'a'] })).toEqual({ ok: true, answers: { ends: ['d', 'a'] } });
    expect(problems(ends, { ends: ['d'] })).toEqual([{ question: 'ends', code: 'too_few' }]);
    expect(problems(ends, { ends: ['d', 'a', 'b'] })).toEqual([{ question: 'ends', code: 'too_many' }]);
    expect(problems(ends, { ends: ['d', 'd'] })).toEqual([{ question: 'ends', code: 'duplicate' }]);
    expect(problems(ends, { ends: ['d', 'e'] })).toEqual([{ question: 'ends', code: 'unknown_option' }]);
    expect(problems(ends, { ends: { best: 'd', worst: 'a' } })).toEqual([{ question: 'ends', code: 'wrong_type' }]);
  });
});

describe('a score per item\'s answer', () => {
  const set = (size = 3): FormDefinition =>
    ({ version: 1, preset: 'multi_ref', layout: 'set', size, reference: { role: 'reference' }, show: { inputs: 'all', fields: [] }, behaviour: { minViewMs: 0, autoAdvance: true, allowSkip: false }, questions: [{ key: 'scores', label: 'S', type: 'multi_slider', required: true, min: 0, max: 100 }] }) as unknown as FormDefinition;

  it('is a whole number from 0 to 100 for every item of the set, 0 included, kept in slot order', () => {
    expect(validateAnswers(set(), { scores: { c: 100, a: 0, b: 37 } })).toEqual({ ok: true, answers: { scores: { a: 0, b: 37, c: 100 } } });
    expect(problems(set(), { scores: { a: 10, b: 20 } })).toEqual([{ question: 'scores', code: 'too_few' }]);
    expect(problems(set(), { scores: { a: 10, b: 20, c: 30, d: 40 } })).toEqual([{ question: 'scores', code: 'unknown_option' }]);
    expect(problems(set(), { scores: { a: 10, b: 20, x: 30 } })).toEqual([{ question: 'scores', code: 'unknown_option' }]);
    expect(problems(set(), { scores: { a: 10, b: 101, c: 30 } })).toEqual([{ question: 'scores', code: 'out_of_range' }]);
    expect(problems(set(), { scores: { a: -1, b: 20, c: 30 } })).toEqual([{ question: 'scores', code: 'out_of_range' }]);
    expect(problems(set(), { scores: { a: 10.5, b: 20, c: 30 } })).toEqual([{ question: 'scores', code: 'wrong_type' }]);
    expect(problems(set(), { scores: { a: '10', b: 20, c: 30 } })).toEqual([{ question: 'scores', code: 'wrong_type' }]);
    expect(problems(set(), { scores: [10, 20, 30] })).toEqual([{ question: 'scores', code: 'wrong_type' }]);
    expect(problems(set(), { scores: 50 })).toEqual([{ question: 'scores', code: 'wrong_type' }]);
    // Nothing scored is nothing answered.
    expect(problems(set(), { scores: {} })).toEqual([{ question: 'scores', code: 'required' }]);
    expect(validateAnswers(set(4), { scores: { a: 1, b: 2, c: 3, d: 4 } }).ok).toBe(true);
  });
});
