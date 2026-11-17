import { describe, expect, it } from 'vitest';
import { orderSpec, problemsUnder, readSpecText, specText, startingSpec } from '../document';
import { validateSpec } from '../validate';

describe('specText and readSpecText', () => {
  it('write the keys in the order of the document, unknown keys last', () => {
    const text = specText({ seed: 's', extra: 1, form: { preset: 'ab' }, name: 'A/B', dataset: 'd', slice: {}, pairing: { all_pairs: true } });
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['name', 'dataset', 'slice', 'form', 'pairing', 'seed', 'extra']);
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('give back the same spec, so a pasted copy is the study it came from', () => {
    const spec = { name: 'Kasım A/B', language: 'en', dataset: 'videos', slice: { where: { family: ['ugc'] } }, form: { preset: 'ab_tie', questions: [{ label: 'Which?' }] }, pairing: { compare: ['model-a', 'model-b'] }, seed: '2026-11-15' };
    const read = readSpecText(specText(spec));
    expect(read).toEqual({ ok: true, spec });
    expect(read.ok && validateSpec(read.spec)).toEqual(validateSpec(spec));
  });

  it('refuse what is not one JSON object, and say why', () => {
    expect(readSpecText('  ')).toEqual({ ok: false, reason: 'empty' });
    expect(readSpecText('name: A/B')).toEqual({ ok: false, reason: 'not_json' });
    expect(readSpecText('[1, 2]')).toEqual({ ok: false, reason: 'not_object' });
    expect(readSpecText('"spec"')).toEqual({ ok: false, reason: 'not_object' });
    expect(readSpecText('null')).toEqual({ ok: false, reason: 'not_object' });
  });

  it('leave out keys without a value', () => {
    expect(orderSpec({ name: 'x', grouping: undefined })).toEqual({ name: 'x' });
  });
});

describe('startingSpec', () => {
  it('is a valid study once it has a name, with a seed of its own', () => {
    const spec = startingSpec({ dataset: 'videos', language: 'tr', seed: '2026-11-15' });
    expect(validateSpec(spec).ok).toBe(false);
    const named = validateSpec({ ...spec, name: 'İlk çalışma' });
    expect(named.ok && named.spec).toMatchObject({ slice: {}, seed: '2026-11-15', audience: { kind: 'internal' }, responses_per_task: 1 });
    expect(named.ok && named.form.preset).toBe('rating');
  });
});

describe('problemsUnder', () => {
  it('takes the problems at a key and under it, not at a key that only starts the same', () => {
    const problems = [
      { code: 'missing' as const, at: 'form.questions.0.label' },
      { code: 'missing' as const, at: 'form' },
      { code: 'bad_value' as const, at: 'formula' },
      { code: 'missing' as const, at: 'pairing' },
    ];
    expect(problemsUnder(problems, 'form').map((p) => p.at)).toEqual(['form.questions.0.label', 'form']);
    expect(problemsUnder(problems, 'form.questions.0')).toHaveLength(1);
  });
});
