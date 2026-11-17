import { describe, expect, it } from 'vitest';
import { companion, presetForm } from '../../forms/presets';
import { resolveForm } from '../../forms/resolve';
import { PRESET_KEYS, type ChoiceQuestion, type FormDefinition } from '../../forms/schema';
import { PRESETS } from '../../forms/presets';
import { LOCALES } from '../../locale';
import { formOverrides, sameJson } from '../overrides';

/** What a spec with these overrides resolves to, in a language. */
const back = (form: FormDefinition, locale: 'tr' | 'en' = 'tr') => {
  const resolved = resolveForm(formOverrides(form, { locale }), { locale });
  return resolved.ok ? resolved.form : resolved.problems;
};

const tie = () => presetForm('ab_tie', { locale: 'tr' });

describe('sameJson', () => {
  it('compares documents, not key order, and reads undefined as a missing key', () => {
    expect(sameJson({ a: 1, b: [1, { c: 'x' }] }, { b: [1, { c: 'x' }], a: 1 })).toBe(true);
    expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: '1' })).toBe(false);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson({ a: [] }, { a: {} })).toBe(false);
    expect(sameJson(null, {})).toBe(false);
  });
});

describe('formOverrides', () => {
  it('writes only the preset of a form nobody changed, in every preset, layout and language', () => {
    for (const key of PRESET_KEYS)
      for (const layout of PRESETS[key].layouts)
        for (const locale of LOCALES) {
          const form = presetForm(key, { locale, layout });
          const written = formOverrides(form, { locale });
          expect(written, `${key} ${layout} ${locale}`).toEqual(layout === PRESETS[key].layouts[0] ? { preset: key } : { preset: key, layout });
          expect(back(form, locale), `${key} ${layout} ${locale}`).toEqual(form);
        }
  });

  it('writes a renamed question as the fields that changed, by position', () => {
    const form = tie();
    form.questions[0] = { ...(form.questions[0] as ChoiceQuestion), key: 'better_ad', label: 'Hangisi daha iyi bir reklam?' };
    expect(formOverrides(form, { locale: 'tr' })).toEqual({ preset: 'ab_tie', questions: [{ key: 'better_ad', label: 'Hangisi daha iyi bir reklam?' }] });
    expect(back(form)).toEqual(form);
  });

  it('writes edited options whole, since the spec replaces options whole', () => {
    const form = tie();
    const question = form.questions[0] as ChoiceQuestion;
    form.questions[0] = { ...question, options: question.options.map((o) => (o.key === 'tie' ? { ...o, label: 'Fark yok' } : o)) };
    const written = formOverrides(form, { locale: 'tr' });
    expect((written.questions as { options: unknown[] }[])[0]?.options).toHaveLength(4);
    expect(back(form)).toEqual(form);
  });

  it('writes companions with their type, and keeps the preset\'s own questions untouched', () => {
    const form = tie();
    form.questions.push({ ...companion('tags', 'tr'), required: true }, { ...companion('comment', 'tr'), label: 'Not' });
    expect(formOverrides(form, { locale: 'tr' })).toEqual({ preset: 'ab_tie', questions: [{ type: 'multi', required: true }, { type: 'text', label: 'Not' }] });
    expect(back(form)).toEqual(form);
  });

  it('writes every criterion when criteria are added or removed', () => {
    const fewer = presetForm('rubric', { locale: 'tr' });
    fewer.questions = fewer.questions.slice(0, 2);
    expect(formOverrides(fewer, { locale: 'tr' })).toEqual({ preset: 'rubric', questions: [{}, {}] });
    expect(back(fewer)).toEqual(fewer);

    const more = presetForm('checklist', { locale: 'en' });
    more.questions.push({ ...(more.questions[2] as ChoiceQuestion), key: 'on_time', label: 'Delivered on time' });
    expect(back(more, 'en')).toEqual(more);
    expect((formOverrides(more, { locale: 'en' }).questions as unknown[]).length).toBe(4);
  });

  it('writes the settings that differ: layout, reference, show and behaviour', () => {
    const form = presetForm('ref_closer', { locale: 'tr' });
    form.reference = { role: 'first_frame' };
    form.show = { inputs: ['prompt'], fields: ['family'] };
    form.behaviour = { ...form.behaviour, minViewMs: 3000 };
    expect(formOverrides(form, { locale: 'tr' })).toEqual({ preset: 'ref_closer', reference: { role: 'first_frame' }, show: { inputs: ['prompt'], fields: ['family'] }, behaviour: { minViewMs: 3000, autoAdvance: true, allowSkip: false } });
    expect(back(form)).toEqual(form);
  });

  it('writes labels in another language as overrides, so changing the study\'s language keeps what a person wrote', () => {
    const form = presetForm('rating', { locale: 'tr' });
    const written = formOverrides(form, { locale: 'en' });
    expect(written).toMatchObject({ preset: 'rating', questions: [{ label: 'Genel kalite' }] });
    expect(back(form, 'en')).toEqual(form);
  });

  it('falls back to the full definition when overrides cannot say it', () => {
    const form = presetForm('rating', { locale: 'tr' });
    const question = form.questions[0];
    if (question?.type !== 'scale') throw new Error('rating is a scale');
    const withoutMinLabel = { ...question };
    delete withoutMinLabel.minLabel;
    form.questions[0] = withoutMinLabel;
    const written = formOverrides(form, { locale: 'tr' });
    expect(written.version).toBe(1);
    expect(back(form)).toEqual(form);
  });

  it('keeps a broken form\'s problems at the question they are about', () => {
    const form = tie();
    form.questions.push({ ...companion('comment', 'tr'), label: '' });
    expect(back(form)).toEqual([{ code: 'missing', at: 'questions.1.label' }]);
    const blank = tie();
    blank.questions[0] = { ...(blank.questions[0] as ChoiceQuestion), label: ' ' };
    expect(back(blank)).toEqual([{ code: 'missing', at: 'questions.0.label' }]);
  });
});

describe('a set\'s overrides', () => {
  it('write its size only when it is not the preset\'s own, and give the same form back', () => {
    const four = presetForm('best_of_n', { locale: 'tr' });
    expect(formOverrides(four, { locale: 'tr' })).toEqual({ preset: 'best_of_n' });
    const six = presetForm('best_of_n', { locale: 'tr', size: 6 });
    expect(formOverrides(six, { locale: 'tr' })).toEqual({ preset: 'best_of_n', size: 6 });
    expect(back(six)).toEqual(six);
    const asked = { ...six, questions: [{ ...six.questions[0], label: 'En iyi kapak hangisi?' }] } as FormDefinition;
    expect(formOverrides(asked, { locale: 'tr' })).toEqual({ preset: 'best_of_n', size: 6, questions: [{ label: 'En iyi kapak hangisi?' }] });
    expect(back(asked)).toEqual(asked);
  });
});
