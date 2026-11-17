import { describe, expect, it } from 'vitest';
import { validateAnswers } from '../answers';
import { presetForm } from '../presets';
import { checkForm, resolveForm } from '../resolve';
import type { FormDefinition, FormResult } from '../schema';

const form = (result: FormResult): FormDefinition => {
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.form;
};
const problems = (result: FormResult) => (result.ok ? [] : result.problems);

describe('resolveForm', () => {
  it('gives a preset\'s default form in the study\'s language', () => {
    expect(form(resolveForm({ preset: 'ab_tie' }, { locale: 'tr' }))).toEqual(presetForm('ab_tie', { locale: 'tr' }));
  });

  it('reads the study spec\'s example: a new question text on a preset, its options kept', () => {
    const resolved = form(resolveForm({ preset: 'ab_tie', questions: [{ key: 'better', label: 'Which one is the better ad?' }] }, { locale: 'en' }));
    expect(resolved.questions).toEqual([
      {
        key: 'better',
        label: 'Which one is the better ad?',
        required: true,
        type: 'choice',
        options: [
          { key: 'a', label: 'A' },
          { key: 'b', label: 'B' },
          { key: 'tie', label: 'Tie', tone: 'neutral' },
          { key: 'both_bad', label: 'Both bad', tone: 'bad' },
        ],
      },
    ]);
  });

  it('expresses the old Review Desk form as binary plus free tags plus a comment', () => {
    const review = form(
      resolveForm(
        {
          preset: 'binary',
          show: { inputs: 'all', fields: ['family', 'duration_s'] },
          questions: [
            { key: 'verdict', label: 'İyi mi?', options: [{ key: 'good', label: 'İyi', tone: 'good' }, { key: 'bad', label: 'Kötü', tone: 'bad' }] },
            { type: 'multi', key: 'focus_points', label: 'Odak noktaları' },
            { type: 'text', key: 'notes', label: 'Not' },
          ],
        },
        { locale: 'tr' },
      ),
    );
    expect(review.questions.map((q) => [q.key, q.type, q.required])).toEqual([
      ['verdict', 'choice', true],
      ['focus_points', 'multi', false],
      ['notes', 'text', false],
    ]);
    expect(review.questions[1]).toMatchObject({ allowCustom: true, options: [] });
    // A row as the old app stored it: a verdict, free tags and a note.
    expect(validateAnswers(review, { verdict: 'bad', focus_points: ['  Hands  Melting', 'lip sync'], notes: 'El kaynıyor.' })).toEqual({
      ok: true,
      answers: { verdict: 'bad', focus_points: ['hands melting', 'lip sync'], notes: 'El kaynıyor.' },
    });
    // And one with only a verdict, which the old app allowed too.
    expect(validateAnswers(review, { verdict: 'good' })).toEqual({ ok: true, answers: { verdict: 'good' } });
  });

  it('expresses the old UGC picks as classify with sure, maybe and no', () => {
    const picks = form(
      resolveForm({ preset: 'classify', questions: [{ key: 'pick', label: 'UGC', options: ['sure', 'maybe', 'no'].map((key) => ({ key, label: key })) }] }, { locale: 'en' }),
    );
    expect(validateAnswers(picks, { pick: 'maybe' }).ok).toBe(true);
  });

  it('matches entries to the preset\'s questions by position', () => {
    const kept = form(resolveForm({ preset: 'rubric', questions: [{}, {}] }, { locale: 'tr' }));
    expect(kept.questions.map((q) => [q.key, q.label])).toEqual([
      ['visual', 'Görsel kalite'],
      ['prompt', 'İsteme uyum'],
    ]);
  });

  it('takes criteria as the list given: fewer, or more shaped like the last', () => {
    const two = form(resolveForm({ preset: 'rubric', questions: [{ key: 'visual' }, { key: 'sound', label: 'Ses' }] }, { locale: 'tr' }));
    expect(two.questions.map((q) => [q.key, q.label, q.type])).toEqual([
      ['visual', 'Görsel kalite', 'scale'],
      ['sound', 'Ses', 'scale'],
    ]);
    const four = form(resolveForm({ preset: 'checklist', questions: [{}, {}, {}, { key: 'no_text', label: 'Yazı yok' }] }, { locale: 'tr' }));
    expect(four.questions[3]).toMatchObject({ key: 'no_text', type: 'choice', options: [{ key: 'yes' }, { key: 'no' }] });
    // An added criterion without a key of its own would repeat the last one's.
    expect(problems(resolveForm({ preset: 'rubric', questions: [{}, {}, {}, {}] }, { locale: 'tr' }))).toEqual([{ code: 'duplicate_key', at: 'questions.3.key' }]);
  });

  it('replaces options whole, within what the preset fixes', () => {
    const relabelled = form(
      resolveForm(
        { preset: 'ab_tie', questions: [{ options: [{ key: 'a', label: 'Sol' }, { key: 'b', label: 'Sağ' }, { key: 'tie', label: 'Aynı' }, { key: 'both_bad', label: 'İkisi de değil' }] }] },
        { locale: 'tr' },
      ),
    );
    expect(relabelled.questions[0]).toMatchObject({ key: 'better', options: [{ label: 'Sol' }, { label: 'Sağ' }, { label: 'Aynı' }, { label: 'İkisi de değil' }] });
    expect(problems(resolveForm({ preset: 'ab_tie', questions: [{ options: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] }] }, { locale: 'tr' }))).toEqual([
      { code: 'fixed_by_preset', at: 'questions.0.options' },
    ]);
  });

  it('refuses what the preset fixes, by name', () => {
    expect(problems(resolveForm({ preset: 'binary', questions: [{ type: 'scale', max: 5 }] }, { locale: 'tr' }))).toEqual([{ code: 'fixed_by_preset', at: 'questions.0.type' }]);
    expect(problems(resolveForm({ preset: 'ab', layout: 'single' }, { locale: 'tr' }))).toEqual([{ code: 'fixed_by_preset', at: 'layout' }]);
    // A second question of the preset's own type is a second own question, and binary has one.
    const options = [{ key: 'p', label: 'P' }, { key: 'q', label: 'Q' }];
    expect(problems(resolveForm({ preset: 'binary', questions: [{}, { type: 'choice', key: 'x', label: 'X', options }] }, { locale: 'tr' }))).toEqual([
      { code: 'too_many', at: 'questions.1' },
    ]);
  });

  it('takes a layout the preset offers, and a reference role of the company\'s own', () => {
    expect(form(resolveForm({ preset: 'real_or_generated', layout: 'pair' }, { locale: 'tr' })).questions[0]).toMatchObject({ label: 'Hangisi gerçek?' });
    expect(form(resolveForm({ preset: 'ref_closer', reference: { role: 'first_frame' } }, { locale: 'tr' })).reference).toEqual({ role: 'first_frame' });
  });

  it('says what is wrong with the envelope itself', () => {
    expect(problems(resolveForm({ questions: [] }, { locale: 'tr' }))).toEqual([{ code: 'missing', at: 'preset' }]);
    expect(problems(resolveForm({ preset: 'mark' }, { locale: 'tr' }))).toEqual([{ code: 'bad_value', at: 'preset' }]);
    expect(problems(resolveForm({ preset: 'binary', colour: 'red' }, { locale: 'tr' }))).toEqual([{ code: 'unknown_key', at: 'colour' }]);
    expect(problems(resolveForm('binary', { locale: 'tr' }))).toEqual([{ code: 'wrong_type', at: '' }]);
  });

  it('checks a full definition as it is, with no defaults of the preset merged in', () => {
    const full = presetForm('ab', { locale: 'en' });
    expect(resolveForm(full, { locale: 'tr' })).toEqual({ ok: true, form: full });
    expect(checkForm({ ...full, layout: 'single' }).ok).toBe(false);
  });
});

describe('a set preset\'s size', () => {
  const size = (input: unknown) => {
    const result = resolveForm(input, { locale: 'tr' });
    return result.ok ? [result.form.size, (result.form.questions[0] as { options?: { key: string }[] }).options?.map((o) => o.key).join('')] : result.problems;
  };

  it('makes the preset\'s questions for that many items, four when not said', () => {
    expect(size({ preset: 'best_of_n' })).toEqual([4, 'abcd']);
    expect(size({ preset: 'best_of_n', size: 3 })).toEqual([3, 'abc']);
    expect(size({ preset: 'best_of_n', size: 8, questions: [{ label: 'En iyi reklam hangisi?' }] })).toEqual([8, 'abcdefgh']);
  });

  it('is a whole number inside the preset\'s range, and only a set preset has one', () => {
    for (const bad of [2, 9, 3.5, '4']) expect(size({ preset: 'best_of_n', size: bad }), String(bad)).toEqual([{ code: 'bad_value', at: 'size' }]);
    expect(size({ preset: 'ab_tie', size: 4 })).toEqual([{ code: 'fixed_by_preset', at: 'size' }]);
  });
});
