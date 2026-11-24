import { describe, expect, it } from 'vitest';
import { parseSpec, SPEC_LIMITS, type StudySpec } from '../spec';

/** The example of docs/product/studies.md, as the YAML reads. */
const EXAMPLE = {
  name: 'UGC comparison, November',
  dataset: 'ugc-videos',
  slice: { where: { batch: 'b2' }, sample: { size: 200, seed: 'nov-1' } },
  form: { preset: 'ab_tie', questions: [{ key: 'better', label: 'Which one is the better ad?' }] },
  pairing: { compare: ['model-a', 'model-b'] as [string, string] },
  audience: { kind: 'internal' as const },
  responses_per_task: 3,
  response_mode: 'independent' as const,
  grouping: { size: 100, seed: 'nov-1', balance_by: ['family'] },
};

const problems = (input: unknown) => {
  const result = parseSpec(input);
  return result.ok ? [] : result.problems.map((p) => `${p.code}@${p.at}`);
};

describe('parseSpec', () => {
  it('reads the documented example and fills in what it leaves out', () => {
    const result = parseSpec(EXAMPLE);
    expect(result.ok && result.spec).toEqual({ ...EXAMPLE, language: 'tr', seed: '' } satisfies StudySpec);
    const least = parseSpec({ name: 'Kısa', dataset: 'videos', slice: 'Hepsi', form: { preset: 'binary' } });
    expect(least.ok && least.spec).toEqual({
      name: 'Kısa',
      language: 'tr',
      dataset: 'videos',
      slice: 'Hepsi',
      form: { preset: 'binary' },
      audience: { kind: 'internal' },
      responses_per_task: 1,
      response_mode: 'independent',
      seed: '',
    });
  });

  it('names what is missing, unknown or of the wrong kind, by its key', () => {
    expect(problems({})).toEqual(['missing@name', 'missing@dataset', 'missing@slice', 'missing@form']);
    expect(problems({ ...EXAMPLE, budget_cap: 100 })).toEqual(['unknown_key@budget_cap']);
    expect(problems({ ...EXAMPLE, form: 'ab_tie' })).toEqual(['wrong_type@form']);
    expect(problems({ ...EXAMPLE, form: [] })).toEqual(['wrong_type@form']);
    expect(problems({ ...EXAMPLE, slice: 7 })).toEqual(['wrong_type@slice']);
    expect(problems(null)).toEqual(['wrong_type@']);
  });

  it('keeps a name to 120 characters, counted as characters, with no space at either end', () => {
    expect(problems({ ...EXAMPLE, name: '' })).toEqual(['missing@name']);
    expect(problems({ ...EXAMPLE, name: ' Kasım' })).toEqual(['bad_value@name']);
    expect(problems({ ...EXAMPLE, name: 'Kasım\n' })).toEqual(['bad_value@name']);
    expect(problems({ ...EXAMPLE, name: 'Ç'.repeat(SPEC_LIMITS.nameLength) })).toEqual([]);
    // Two UTF-16 units each, one character each: the database's length.
    expect(problems({ ...EXAMPLE, name: '😀'.repeat(SPEC_LIMITS.nameLength) })).toEqual([]);
    expect(problems({ ...EXAMPLE, name: 'x'.repeat(SPEC_LIMITS.nameLength + 1) })).toEqual(['too_long@name']);
  });

  it('takes a slice by the name of a frozen one, or as a definition checked by the slice rules', () => {
    expect(problems({ ...EXAMPLE, slice: 'Türkçe öğeler' })).toEqual([]);
    expect(problems({ ...EXAMPLE, slice: '' })).toEqual(['missing@slice']);
    expect(problems({ ...EXAMPLE, slice: 'x'.repeat(81) })).toEqual(['too_long@slice']);
    expect(problems({ ...EXAMPLE, slice: {} })).toEqual([]);
    expect(problems({ ...EXAMPLE, slice: { sample: { size: 0, seed: 's' }, colour: 'red' } })).toEqual(['bad_value@slice.sample.size', 'unknown_key@slice.colour']);
  });

  it('pairs either two named variants or all of them, never both, never one variant with itself', () => {
    expect(problems({ ...EXAMPLE, pairing: { all_pairs: true } })).toEqual([]);
    expect(problems({ ...EXAMPLE, pairing: {} })).toEqual(['missing@pairing.compare']);
    expect(problems({ ...EXAMPLE, pairing: { compare: ['model-a', 'model-b'], all_pairs: true } })).toEqual(['bad_value@pairing.compare']);
    expect(problems({ ...EXAMPLE, pairing: { compare: ['model-a', 'model-a'] } })).toEqual(['duplicate@pairing.compare.1']);
    expect(problems({ ...EXAMPLE, pairing: { compare: ['model-a'] } })).toEqual(['too_few@pairing.compare']);
    expect(problems({ ...EXAMPLE, pairing: { all_pairs: false } })).toEqual(['bad_value@pairing.all_pairs']);
  });

  it('allows the organization\'s own members or one of its panels, and one decision per task in shared mode', () => {
    // A panel by its slug (D-046); anything else is refused. A panel study is a queue, so these leave out the groups.
    const queue: Record<string, unknown> = { ...EXAMPLE };
    delete queue.grouping;
    expect(problems({ ...queue, audience: { kind: 'panel', panel: 'izmir-panel' } })).toEqual([]);
    expect(problems({ ...queue, audience: { kind: 'panel' } })).toEqual(['missing@audience.panel']);
    expect(problems({ ...queue, audience: { kind: 'panel', panel: 'Not A Slug' } })).toEqual(['bad_value@audience.panel']);
    expect(problems({ ...queue, audience: { kind: 'panel', panel: 'x', extra: 1 } })).toEqual(['unknown_key@audience.extra']);
    expect(problems({ ...queue, audience: { kind: 'internal', panel: 'x' } })).toEqual(['unknown_key@audience.panel']);
    expect(problems({ ...queue, audience: { kind: 'link' } })).toEqual([]);
    expect(problems({ ...queue, audience: { kind: 'link', panel: 'x' } })).toEqual(['unknown_key@audience.panel']);
    expect(problems({ ...queue, audience: { kind: 'everyone' } })).toEqual(['bad_value@audience.kind']);
    expect(problems({ ...queue, audience: { kind: 'link' }, grouping: { size: 10 } })).toEqual(['bad_value@audience']);
    // No groups, no shared decision.
    expect(problems({ ...queue, audience: { kind: 'panel', panel: 'x' }, grouping: { size: 10 } })).toEqual(['bad_value@audience']);
    expect(problems({ ...queue, audience: { kind: 'panel', panel: 'x' }, response_mode: 'shared', responses_per_task: 1 })).toEqual(['bad_value@audience']);
    expect(problems({ ...EXAMPLE, response_mode: 'shared' })).toEqual(['bad_value@responses_per_task']);
    expect(problems({ ...EXAMPLE, response_mode: 'shared', responses_per_task: 1 })).toEqual([]);
    expect(problems({ ...EXAMPLE, responses_per_task: 0 })).toEqual(['bad_value@responses_per_task']);
    expect(problems({ ...EXAMPLE, responses_per_task: SPEC_LIMITS.responsesPerTask + 1 })).toEqual(['bad_value@responses_per_task']);
    expect(problems({ ...EXAMPLE, response_mode: 'together' })).toEqual(['bad_value@response_mode']);
    expect(problems({ ...EXAMPLE, language: 'de' })).toEqual(['bad_value@language']);
  });

  it('checks a grouping, a seed and a dataset slug', () => {
    expect(problems({ ...EXAMPLE, grouping: { size: 50 } })).toEqual([]);
    expect(problems({ ...EXAMPLE, grouping: { size: 0 } })).toEqual(['bad_value@grouping.size']);
    expect(problems({ ...EXAMPLE, grouping: { size: 10, balance_by: ['family', 'family'] } })).toEqual(['duplicate@grouping.balance_by.1']);
    expect(problems({ ...EXAMPLE, grouping: { size: 10, balance_by: [] } })).toEqual(['too_few@grouping.balance_by']);
    expect(problems({ ...EXAMPLE, grouping: { size: 10, balance_by: ['bad key'] } })).toEqual(['bad_value@grouping.balance_by.0']);
    expect(problems({ ...EXAMPLE, seed: '' })).toEqual(['missing@seed']);
    expect(problems({ ...EXAMPLE, seed: 'x'.repeat(SPEC_LIMITS.seedLength + 1) })).toEqual(['too_long@seed']);
    expect(problems({ ...EXAMPLE, dataset: 'UGC videos' })).toEqual(['bad_value@dataset']);
  });
});

describe('the variants a study compares', () => {
  const compare = (list: unknown) => problems({ ...EXAMPLE, pairing: { compare: list } });

  it('are two to eight names, each once', () => {
    expect(compare(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])).toEqual([]);
    expect(compare(['a'])).toEqual(['too_few@pairing.compare']);
    expect(compare(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])).toEqual(['too_many@pairing.compare']);
    expect(compare(['a', 'b', 'a'])).toEqual(['duplicate@pairing.compare.2']);
    expect(compare(['a', ''])).toEqual(['missing@pairing.compare.1']);
  });
});
