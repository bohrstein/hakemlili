import { describe, expect, it } from 'vitest';
import { presetForm } from '../../forms/presets';
import { studyMinutes, validateSpec } from '../validate';

const SPEC = {
  name: 'UGC comparison, November',
  dataset: 'ugc-videos',
  slice: { sample: { size: 200, seed: 'nov-1' } },
  form: { preset: 'ab_tie', questions: [{ key: 'better', label: 'Which one is the better ad?' }] },
  pairing: { compare: ['model-a', 'model-b'] },
  responses_per_task: 3,
};

const problems = (input: unknown) => {
  const result = validateSpec(input);
  return result.ok ? [] : result.problems.map((p) => `${p.code}@${p.at}`);
};

describe('validateSpec', () => {
  it('resolves the form in the study\'s language, keeping what the spec writes itself', () => {
    const tr = validateSpec(SPEC);
    expect(tr.ok && tr.form.questions[0]).toMatchObject({ key: 'better', label: 'Which one is the better ad?' });
    expect(tr.ok && tr.form.questions[0]?.type === 'choice' && tr.form.questions[0].options.map((o) => o.label)).toEqual(['A', 'B', 'Eşit', 'İkisi de kötü']);
    const en = validateSpec({ ...SPEC, language: 'en' });
    expect(en.ok && en.form.questions[0]?.type === 'choice' && en.form.questions[0].options.map((o) => o.label)).toEqual(['A', 'B', 'Tie', 'Both bad']);
    expect(tr.ok && tr.spec.language).toBe('tr');
  });

  it('reports the spec\'s problems and the form\'s together, the form\'s under form', () => {
    expect(problems({ ...SPEC, seed: '', form: { preset: 'ab', questions: [{ type: 'scale' }] } })).toEqual(['missing@seed', 'fixed_by_preset@form.questions.0.type']);
    expect(problems({ ...SPEC, form: { preset: 'nope' } })).toEqual(['bad_value@form.preset']);
    expect(problems({ ...SPEC, form: undefined })).toEqual(['missing@form']);
  });

  it('asks a pair for its pairing and refuses one on a single item', () => {
    expect(problems({ ...SPEC, pairing: undefined })).toEqual(['missing@pairing']);
    expect(problems({ ...SPEC, form: { preset: 'rating' } })).toEqual(['bad_value@pairing']);
    expect(problems({ ...SPEC, form: { preset: 'rating' }, pairing: undefined })).toEqual([]);
    expect(problems({ ...SPEC, form: { preset: 'real_or_generated', layout: 'pair' }, pairing: { all_pairs: true } })).toEqual([]);
  });
});

describe('studyMinutes', () => {
  it('counts every task answered as many times as the study asks, at the form\'s seconds, rounded up', () => {
    // An A/B form with tie is 30 s a task: 200 tasks by 3 reviewers is 300 minutes.
    expect(studyMinutes(presetForm('ab_tie', { locale: 'tr' }), 200, 3)).toBe(300);
    // A binary form is 15 s: 5 tasks once is 75 s, two minutes when rounded up.
    expect(studyMinutes(presetForm('binary', { locale: 'tr' }), 5, 1)).toBe(2);
    expect(studyMinutes(presetForm('binary', { locale: 'tr' }), 0, 3)).toBe(0);
  });
});

describe('a set study', () => {
  const SET = { name: 'Dört model', dataset: 'ugc-videos', slice: {}, form: { preset: 'best_of_n' }, pairing: { compare: ['m1', 'm2', 'm3', 'm4'] } };

  it('shows the variants it compares: the form takes its size from them when it names none', () => {
    const four = validateSpec(SET);
    expect(four.ok && [four.form.layout, four.form.size]).toEqual(['set', 4]);
    const three = validateSpec({ ...SET, pairing: { compare: ['m1', 'm2', 'm3'] } });
    expect(three.ok && [three.form.size, three.form.questions[0]]).toMatchObject([3, { options: [{ key: 'a' }, { key: 'b' }, { key: 'c' }] }]);
  });

  it('needs as many variants as its size, by name', () => {
    expect(problems({ ...SET, form: { preset: 'best_of_n', size: 4 }, pairing: { compare: ['m1', 'm2', 'm3'] } })).toEqual(['too_few@pairing.compare']);
    expect(problems({ ...SET, form: { preset: 'best_of_n', size: 3 } })).toEqual(['too_many@pairing.compare']);
    expect(problems({ ...SET, pairing: { all_pairs: true } })).toEqual(['bad_value@pairing']);
    expect(problems({ ...SET, pairing: undefined })).toEqual(['missing@pairing']);
    // Two variants are a pair's: a set shows three at least.
    expect(problems({ ...SET, pairing: { compare: ['m1', 'm2'] } })).toEqual(['bad_value@form.size']);
  });

  it('leaves a pair with its two, and a single item with none', () => {
    expect(problems({ ...SPEC, pairing: { compare: ['m1', 'm2', 'm3'] } })).toEqual(['too_many@pairing.compare']);
    expect(problems({ ...SPEC, form: { preset: 'rating' } })).toEqual(['bad_value@pairing']);
  });
});

describe('a hidden reference', () => {
  const MUSHRA = { name: 'Ses', dataset: 'tts', slice: {}, form: { preset: 'multi_ref' }, pairing: { compare: ['original', 'm1', 'm2'], hidden_reference: 'original' } };

  it('is one of the variants a scored set shows', () => {
    const study = validateSpec(MUSHRA);
    expect(study.ok && [study.spec.pairing, study.form.size, study.form.reference]).toEqual([MUSHRA.pairing, 3, { role: 'reference' }]);
    expect(validateSpec({ ...MUSHRA, pairing: { compare: ['original', 'm1', 'm2'] } }).ok).toBe(true);
    expect(problems({ ...MUSHRA, pairing: { compare: ['m1', 'm2', 'm3'], hidden_reference: 'original' } })).toEqual(['bad_value@pairing.hidden_reference']);
    expect(problems({ ...MUSHRA, pairing: { all_pairs: true, hidden_reference: 'original' } })).toContain('bad_value@pairing.hidden_reference');
  });

  it('means nothing where the items are not each scored', () => {
    expect(problems({ ...MUSHRA, form: { preset: 'ranking' } })).toEqual(['bad_value@pairing.hidden_reference']);
    expect(problems({ ...MUSHRA, form: { preset: 'best_of_n' } })).toEqual(['bad_value@pairing.hidden_reference']);
    expect(problems({ ...SPEC, pairing: { compare: ['model-a', 'model-b'], hidden_reference: 'model-a' } })).toEqual(['bad_value@pairing.hidden_reference']);
  });
});
