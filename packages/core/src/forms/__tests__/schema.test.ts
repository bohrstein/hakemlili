import { describe, expect, it } from 'vitest';
import { parseForm, type FormProblem } from '../schema';

const choice = (options: string[], over: Record<string, unknown> = {}) => ({
  key: 'q',
  label: 'Question',
  type: 'choice',
  options: options.map((key) => ({ key, label: key.toUpperCase() })),
  ...over,
});
const form = (over: Record<string, unknown> = {}) => ({ version: 1, preset: 'binary', layout: 'single', questions: [choice(['good', 'bad'])], ...over });
const problems = (input: unknown): FormProblem[] => {
  const result = parseForm(input);
  return result.ok ? [] : result.problems;
};

describe('parseForm', () => {
  it('accepts a small form and fills in what it leaves out', () => {
    const result = parseForm(form({ questions: [choice(['good', 'bad']), { key: 'note', label: 'Note', type: 'text', required: false }] }));
    expect(result.ok && result.form).toMatchObject({
      show: { inputs: 'all', fields: [] },
      behaviour: { minViewMs: 0, autoAdvance: true, allowSkip: false },
      questions: [{ required: true }, { type: 'text', required: false, maxLength: 2000, multiline: true }],
    });
  });

  it('names the field of each problem with a stable code', () => {
    expect(problems({ ...form(), version: undefined })).toEqual([{ code: 'missing', at: 'version' }]);
    expect(problems(form({ questions: [] }))).toEqual([{ code: 'too_few', at: 'questions' }]);
    expect(problems(form({ questions: Array.from({ length: 9 }, (_, i) => choice(['good', 'bad'], { key: `q${i}` })) }))).toEqual([{ code: 'too_many', at: 'questions' }]);
    expect(problems(form({ questions: [choice(['good', 'bad'], { key: 'Verdict' })] }))).toEqual([{ code: 'bad_value', at: 'questions.0.key' }]);
    expect(problems(form({ questions: [choice(['good', 'bad']), choice(['good', 'bad'])] }))).toEqual([{ code: 'duplicate_key', at: 'questions.1.key' }]);
    expect(problems(form({ questions: [choice(['good', 'bad'], { label: '   ' })] }))).toEqual([{ code: 'missing', at: 'questions.0.label' }]);
    expect(problems(form({ questions: [choice(['good', 'bad'], { colour: 'red' })] }))).toEqual([{ code: 'unknown_key', at: 'questions.0.colour' }]);
    expect(problems(form({ extra: true }))).toEqual([{ code: 'unknown_key', at: 'extra' }]);
  });

  it('knows the shape of each answer type', () => {
    expect(problems(form({ questions: [{ key: 'q', label: 'Q' }] }))).toEqual([{ code: 'missing', at: 'questions.0.type' }]);
    expect(problems(form({ questions: [{ key: 'q', label: 'Q', type: 'mark' }] }))).toEqual([{ code: 'bad_value', at: 'questions.0.type' }]);
    expect(problems(form({ questions: [choice(['only'])] }))).toEqual([{ code: 'too_few', at: 'questions.0.options' }]);
    expect(problems(form({ questions: [choice(Array.from({ length: 10 }, (_, i) => `o${i}`))] }))).toEqual([{ code: 'too_many', at: 'questions.0.options' }]);
    expect(problems(form({ questions: [choice(['good', 'good'])] }))).toEqual([{ code: 'duplicate_key', at: 'questions.0.options.1.key' }]);
    expect(problems(form({ questions: [{ key: 'q', label: 'Q', type: 'scale', max: 6 }] }))).toEqual([{ code: 'bad_value', at: 'questions.0.max' }]);
    expect(problems(form({ questions: [{ key: 'q', label: 'Q', type: 'multi' }] }))).toEqual([{ code: 'too_few', at: 'questions.0.options' }]);
    expect(problems(form({ questions: [{ key: 'q', label: 'Q', type: 'multi', allowCustom: true, min: 3, max: 2 }] }))).toEqual([{ code: 'bad_value', at: 'questions.0.min' }]);
    expect(problems(form({ questions: [{ key: 'q', label: 'Q', type: 'multi', options: [{ key: 'x', label: 'X' }], max: 2 }] }))).toEqual([{ code: 'bad_value', at: 'questions.0.max' }]);
    expect(problems(form({ questions: [{ key: 'q', label: 'Q', type: 'text', maxLength: 20_000 }] }))).toEqual([{ code: 'bad_value', at: 'questions.0.maxLength' }]);
  });

  it('refuses what is not built yet, and a layout there is not', () => {
    expect(problems(form({ layout: 'grid' }))).toEqual([{ code: 'bad_value', at: 'layout' }]);
    expect(problems(form({ preset: 'mark' }))).toEqual([{ code: 'bad_value', at: 'preset' }]);
  });

  it('keeps the slot keys of a pair for picking between the items', () => {
    expect(problems(form({ questions: [choice(['a', 'b'])] }))).toEqual([{ code: 'reserved_key', at: 'questions.0.options' }]);
    const pair = (options: string[]) => form({ preset: 'ab', layout: 'pair', questions: [choice(options)] });
    expect(problems(pair(['a', 'b', 'tie', 'both_bad']))).toEqual([]);
    expect(problems(pair(['a', 'yes']))).toEqual([{ code: 'reserved_key', at: 'questions.0.options' }]);
    expect(problems(pair(['a', 'tie']))).toEqual([{ code: 'reserved_key', at: 'questions.0.options' }]);
    // A choice in a pair may be about something else, as long as it does not borrow the slot keys.
    expect(problems(pair(['yes', 'no']))).toEqual([]);
  });

  it('checks what the reviewer is shown and how the desk behaves', () => {
    expect(problems(form({ show: { inputs: ['Prompt'] } }))).toEqual([{ code: 'bad_value', at: 'show.inputs.0' }]);
    expect(problems(form({ show: { inputs: ['prompt'], fields: ['family', 'duration_s'] } }))).toEqual([]);
    expect(problems(form({ behaviour: { minViewMs: 90_000 } }))).toEqual([{ code: 'bad_value', at: 'behaviour.minViewMs' }]);
  });
});

describe('a slider question', () => {
  const slider = (over: Record<string, unknown> = {}) => form({ preset: 'slider', questions: [{ key: 'score', label: 'Score', type: 'slider', ...over }] });

  it('runs from 0 to 100, filled in when left out, with its ends named or not', () => {
    const result = parseForm(slider({ minLabel: 'Poor', maxLabel: 'Great' }));
    expect(result.ok && result.form.questions[0]).toEqual({ key: 'score', label: 'Score', type: 'slider', required: true, min: 0, max: 100, minLabel: 'Poor', maxLabel: 'Great' });
  });

  it('has no other range, no options and no blank end', () => {
    expect(problems(slider({ max: 10 }))).toEqual([{ code: 'bad_value', at: 'questions.0.max' }]);
    expect(problems(slider({ min: 1 }))).toEqual([{ code: 'bad_value', at: 'questions.0.min' }]);
    expect(problems(slider({ options: [] }))).toEqual([{ code: 'unknown_key', at: 'questions.0.options' }]);
    expect(problems(slider({ minLabel: '  ' }))).toEqual([{ code: 'missing', at: 'questions.0.minLabel' }]);
  });
});

describe('a set', () => {
  const pick = (keys: string[]) => choice(keys, { key: 'best' });
  const set = (over: Record<string, unknown> = {}) => form({ preset: 'best_of_n', layout: 'set', size: 4, questions: [pick(['a', 'b', 'c', 'd'])], ...over });

  it('says how many items it shows, three to eight, and nothing else has a size', () => {
    expect(parseForm(set()).ok).toBe(true);
    expect(problems(set({ size: undefined }))).toContainEqual({ code: 'missing', at: 'size' });
    expect(problems(set({ size: 2, questions: [choice(['x', 'y'])] }))).toEqual([{ code: 'bad_value', at: 'size' }]);
    expect(problems(set({ size: 9, questions: [choice(['x', 'y'])] }))).toEqual([{ code: 'bad_value', at: 'size' }]);
    expect(problems(set({ size: 3.5, questions: [choice(['x', 'y'])] }))).toEqual([{ code: 'wrong_type', at: 'size' }]);
    expect(problems(form({ size: 4 }))).toEqual([{ code: 'bad_value', at: 'size' }]);
  });

  it('picks among all its items or is about something else, and has no draw', () => {
    expect(parseForm(set({ size: 3, questions: [pick(['c', 'a', 'b'])] })).ok).toBe(true);
    expect(parseForm(set({ questions: [choice(['sharp', 'soft'])] })).ok).toBe(true);
    for (const keys of [['a', 'b', 'c'], ['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'other'], ['a', 'b', 'c', 'tie'], ['sharp', 'both_bad']]) {
      expect(problems(set({ questions: [pick(keys)] })), keys.join()).toEqual([{ code: 'reserved_key', at: 'questions.0.options' }]);
    }
  });
});

describe('a ranking and a best-worst', () => {
  const rank = { key: 'order', label: 'Order', type: 'rank' };
  const ends = { key: 'ends', label: 'Ends', type: 'best_worst', bestLabel: 'Best', worstLabel: 'Worst' };
  const set = (questions: unknown[], over: Record<string, unknown> = {}) => form({ preset: 'ranking', layout: 'set', size: 4, questions, ...over });

  it('are questions of a set, with nothing to list: the items are their options', () => {
    expect(parseForm(set([rank]))).toMatchObject({ ok: true, form: { questions: [{ type: 'rank', required: true }] } });
    expect(parseForm(set([ends], { preset: 'best_worst' }))).toMatchObject({ ok: true, form: { questions: [{ bestLabel: 'Best', worstLabel: 'Worst' }] } });
    expect(problems(set([{ ...rank, options: [] }]))).toEqual([{ code: 'unknown_key', at: 'questions.0.options' }]);
  });

  it('have no meaning where there are no items to put in order', () => {
    expect(problems(form({ questions: [rank] }))).toEqual([{ code: 'bad_value', at: 'questions.0.type' }]);
    expect(problems(form({ preset: 'ab', layout: 'pair', questions: [ends] }))).toEqual([{ code: 'bad_value', at: 'questions.0.type' }]);
  });

  it('name the two ends of a best-worst, in words a person reads', () => {
    expect(problems(set([{ ...ends, bestLabel: undefined }]))).toEqual([{ code: 'missing', at: 'questions.0.bestLabel' }]);
    expect(problems(set([{ ...ends, worstLabel: '  ' }]))).toEqual([{ code: 'missing', at: 'questions.0.worstLabel' }]);
    expect(problems(set([{ ...ends, worstLabel: 'x'.repeat(81) }]))).toEqual([{ code: 'too_long', at: 'questions.0.worstLabel' }]);
  });
});

describe('a score per item', () => {
  const scores = { key: 'scores', label: 'Scores', type: 'multi_slider' };
  const set = (over: Record<string, unknown> = {}, question: Record<string, unknown> = {}) =>
    form({ preset: 'multi_ref', layout: 'set', size: 4, reference: { role: 'reference' }, questions: [{ ...scores, ...question }], ...over });

  it('is a set\'s question, always 0 to 100, with nothing to list', () => {
    expect(parseForm(set())).toMatchObject({ ok: true, form: { questions: [{ type: 'multi_slider', min: 0, max: 100, required: true }] } });
    expect(parseForm(set({}, { minLabel: 'Far', maxLabel: 'Same' })).ok).toBe(true);
    expect(problems(set({}, { max: 10 }))).toEqual([{ code: 'bad_value', at: 'questions.0.max' }]);
    expect(problems(set({}, { min: 1 }))).toEqual([{ code: 'bad_value', at: 'questions.0.min' }]);
    expect(problems(set({}, { options: [] }))).toEqual([{ code: 'unknown_key', at: 'questions.0.options' }]);
    expect(problems(set({}, { maxLabel: ' ' }))).toEqual([{ code: 'missing', at: 'questions.0.maxLabel' }]);
  });

  it('has no meaning where there is one item, or two', () => {
    expect(problems(form({ questions: [scores] }))).toEqual([{ code: 'bad_value', at: 'questions.0.type' }]);
    expect(problems(form({ preset: 'ab', layout: 'pair', questions: [scores] }))).toEqual([{ code: 'bad_value', at: 'questions.0.type' }]);
  });
});
