import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '../../locale';
import { DEFAULT_REFERENCE_ROLE, PRESETS, checkPreset, companion, presetForm } from '../presets';
import { checkForm } from '../resolve';
import { PRESET_KEYS, parseForm, type FormDefinition, type FormProblem } from '../schema';

const problemsOf = (form: FormDefinition): FormProblem[] => {
  const parsed = parseForm(form);
  return parsed.ok ? checkPreset(parsed.form) : parsed.problems;
};

describe('the slider preset', () => {
  it('is one slider on a single item, which a company may follow with tags and a comment but not replace', () => {
    const form = presetForm('slider', { locale: 'en' });
    expect(form).toMatchObject({ layout: 'single', questions: [{ type: 'slider', key: 'score', min: 0, max: 100, minLabel: 'Very poor', maxLabel: 'Very good' }] });
    expect(problemsOf(form)).toEqual([]);
    expect(problemsOf({ ...form, questions: [...form.questions, { key: 'note', label: 'Note', type: 'text', required: false }] } as never)).toEqual([]);
    expect(problemsOf({ ...form, questions: [...form.questions, { ...form.questions[0], key: 'second' }] } as never)).toEqual([{ code: 'too_many', at: 'questions.1' }]);
    expect(problemsOf({ ...form, questions: [{ key: 'score', label: 'S', type: 'scale', max: 5 }] } as never)).toContainEqual({ code: 'fixed_by_preset', at: 'questions.0.type' });
    expect(problemsOf({ ...form, layout: 'pair' })).toEqual([{ code: 'fixed_by_preset', at: 'layout' }]);
  });
});

describe('the classify preset', () => {
  it('asks which class the output is in, with three words that name the verdict (P2-13)', () => {
    const tr = presetForm('classify', { locale: 'tr' }).questions[0];
    const en = presetForm('classify', { locale: 'en' }).questions[0];
    expect(tr).toMatchObject({ key: 'pick', label: 'Bu çıktı hangi sınıfa giriyor?' });
    expect(en).toMatchObject({ key: 'pick', label: 'Which class is this output in?' });
    expect(tr?.type === 'choice' && tr.options.map((o) => [o.key, o.label, o.tone])).toEqual([
      ['usable', 'Kullanılabilir', 'good'],
      ['fix', 'Düzeltilmeli', 'neutral'],
      ['unusable', 'Kullanılamaz', 'bad'],
    ]);
    expect(en?.type === 'choice' && en.options.map((o) => o.label)).toEqual(['Usable', 'Needs fixing', 'Unusable']);
  });
});

describe('PRESETS', () => {
  it('are the rows of the preset table in docs/product/forms.md that are built: Phase 1a\'s, and Phase 2\'s marked so', () => {
    const forms = readFileSync(resolve(__dirname, '../../../../../docs/product/forms.md'), 'utf8');
    const table = forms.slice(forms.indexOf('## Presets'), forms.indexOf('\n## ', forms.indexOf('## Presets') + 1));
    const built = [...table.matchAll(/^\| `([a-z_]+)` \|.*\| (?:1a|2 \(built\)) \|$/gm)].map((match) => match[1]);
    expect(built).toEqual([...PRESET_KEYS]);
    expect(Object.keys(PRESETS)).toEqual([...PRESET_KEYS]);
    // A row of a later phase that is not marked built is not in code.
    expect(table).toMatch(/^\| `mark` \|.*\| 3 \|$/m);
  });

  it('each give a default form that passes every rule, in every language and layout', () => {
    for (const key of PRESET_KEYS) {
      for (const locale of LOCALES) {
        for (const layout of PRESETS[key].layouts) {
          const form = presetForm(key, { locale, layout });
          expect(checkForm(form), `${key} ${locale} ${layout}`).toEqual({ ok: true, form });
        }
      }
    }
  });

  it('write their default labels in both languages', () => {
    for (const key of PRESET_KEYS) {
      const tr = presetForm(key, { locale: 'tr' });
      const en = presetForm(key, { locale: 'en' });
      expect(tr.questions.map((q) => q.key)).toEqual(en.questions.map((q) => q.key));
      expect(tr.questions[0]?.label, key).not.toBe(en.questions[0]?.label);
    }
  });

  it('pin a reference for the reference presets only', () => {
    expect(presetForm('ref_rating', { locale: 'tr' }).reference).toEqual({ role: DEFAULT_REFERENCE_ROLE });
    expect(presetForm('ref_closer', { locale: 'tr' }).layout).toBe('pair');
    expect(presetForm('rating', { locale: 'tr' }).reference).toBeUndefined();
  });

  it('change the question with the layout where a preset has two', () => {
    expect(presetForm('real_or_generated', { locale: 'en', layout: 'pair' }).questions[0]).toMatchObject({ label: 'Which one is real?', options: [{ key: 'a' }, { key: 'b' }] });
    expect(presetForm('real_or_generated', { locale: 'en' }).questions[0]).toMatchObject({ options: [{ key: 'real' }, { key: 'generated' }] });
  });
});

describe('checkPreset', () => {
  const base = (key: (typeof PRESET_KEYS)[number]) => presetForm(key, { locale: 'en' });

  it('keeps the layout and the reference the preset needs', () => {
    expect(problemsOf({ ...base('binary'), layout: 'pair' })).toEqual([{ code: 'fixed_by_preset', at: 'layout' }]);
    const noReference: FormDefinition = { ...base('ref_rating') };
    delete noReference.reference;
    expect(problemsOf(noReference)).toEqual([{ code: 'missing', at: 'reference' }]);
  });

  it('keeps the type and the number of the preset\'s own questions', () => {
    const binary = base('binary');
    expect(problemsOf({ ...binary, questions: [companion('comment', 'en')] })).toEqual([{ code: 'fixed_by_preset', at: 'questions.0.type' }]);
    const rating = base('rating');
    expect(problemsOf({ ...rating, questions: [rating.questions[0]!, { ...rating.questions[0]!, key: 'second' }] })).toEqual([{ code: 'too_many', at: 'questions.1' }]);
    const rubric = base('rubric');
    const criteria = Array.from({ length: 8 }, (_, i) => ({ ...rubric.questions[0]!, key: `c${i}` }));
    expect(problemsOf({ ...rubric, questions: criteria })).toEqual([]);
  });

  it('keeps the option keys or their number where the preset fixes them', () => {
    const tie = base('ab_tie');
    const q = tie.questions[0]!;
    expect(problemsOf({ ...tie, questions: [{ ...q, type: 'choice', options: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'tie', label: 'Tie' }] }] })).toEqual([
      { code: 'fixed_by_preset', at: 'questions.0.options' },
    ]);
    const binary = base('binary');
    expect(problemsOf({ ...binary, questions: [{ ...binary.questions[0]!, type: 'choice', options: ['x', 'y', 'z'].map((k) => ({ key: k, label: k })) }] })).toEqual([
      { code: 'too_many', at: 'questions.0.options' },
    ]);
    const criteria = base('ab_criteria');
    expect(problemsOf({ ...criteria, questions: [{ ...criteria.questions[0]!, type: 'choice', options: ['yes', 'no'].map((k) => ({ key: k, label: k })) }] })).toEqual([
      { code: 'fixed_by_preset', at: 'questions.0.options' },
    ]);
    const graded = base('ab_graded');
    expect(problemsOf({ ...graded, questions: [{ ...graded.questions[0]!, type: 'scale', min: 1, max: 5 }] })).toEqual([{ code: 'fixed_by_preset', at: 'questions.0.max' }]);
  });

  it('lets any preset add one tags question and one comment question after its own, and nothing else', () => {
    const binary = base('binary');
    expect(problemsOf({ ...binary, questions: [...binary.questions, companion('tags', 'en'), companion('comment', 'en')] })).toEqual([]);
    expect(problemsOf({ ...binary, questions: [...binary.questions, companion('comment', 'en'), { ...companion('comment', 'en'), key: 'more' }] })).toEqual([
      { code: 'too_many', at: 'questions.2' },
    ]);
    const rating = base('rating');
    expect(problemsOf({ ...binary, questions: [...binary.questions, rating.questions[0]!] })).toEqual([{ code: 'fixed_by_preset', at: 'questions.1.type' }]);
    // A comment preset's own question is the comment: a second one is one too many of its own.
    const comment = base('comment');
    expect(problemsOf({ ...comment, questions: [...comment.questions, companion('tags', 'en')] })).toEqual([]);
    expect(problemsOf({ ...comment, questions: [...comment.questions, { ...companion('comment', 'en'), key: 'more' }] })).toEqual([{ code: 'too_many', at: 'questions.1' }]);
  });
});

describe('the best_of_n preset', () => {
  it('is one choice among a set\'s items, named by their place, for four items unless told', () => {
    const form = presetForm('best_of_n', { locale: 'en' });
    expect(form).toMatchObject({ layout: 'set', size: 4, questions: [{ type: 'choice', key: 'best', options: [{ key: 'a', label: '1' }, { key: 'b', label: '2' }, { key: 'c', label: '3' }, { key: 'd', label: '4' }] }] });
    expect(problemsOf(form)).toEqual([]);
    const six = presetForm('best_of_n', { locale: 'tr', size: 6 });
    expect(six.size).toBe(6);
    expect((six.questions[0] as { options: { key: string }[] }).options.map((o) => o.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(problemsOf(six)).toEqual([]);
  });

  it('must pick among the items, on a set', () => {
    const form = presetForm('best_of_n', { locale: 'en' });
    const about = { ...form, questions: [{ ...form.questions[0], options: [{ key: 'sharp', label: 'Sharp' }, { key: 'soft', label: 'Soft' }] }] };
    expect(problemsOf(about as never)).toEqual([{ code: 'fixed_by_preset', at: 'questions.0.options' }]);
    const asPair = { ...form, layout: 'pair', size: undefined, questions: [{ ...form.questions[0], options: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] }] };
    expect(problemsOf(asPair as never)).toContainEqual({ code: 'fixed_by_preset', at: 'layout' });
  });
});
