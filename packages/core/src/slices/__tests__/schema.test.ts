import { describe, expect, it } from 'vitest';
import { SLICE_LIMITS, parseSliceDefinition } from '../schema';

const problems = (input: unknown) => {
  const result = parseSliceDefinition(input);
  return result.ok ? [] : result.problems;
};

describe('parseSliceDefinition', () => {
  it('accepts every kind of filter, and nothing at all (the whole dataset)', () => {
    expect(parseSliceDefinition({})).toEqual({ ok: true, definition: {} });
    expect(parseSliceDefinition(undefined).ok).toBe(true);
    const full = { where: { family: ['ugc', 'product'], duration_s: 8, reviewed: false, note: null }, imports: ['Kasım'], variants: ['model-a', 'model-b'], sample: { size: 200, seed: 'nov-1', perVariant: true } };
    expect(parseSliceDefinition(full)).toEqual({ ok: true, definition: full });
    expect(parseSliceDefinition({ ids: ['p-1', 'p-2'] }).ok).toBe(true);
  });

  it('names the field of each problem', () => {
    expect(problems({ colour: 'red' })).toEqual([{ code: 'unknown_key', at: 'colour' }]);
    expect(problems({ where: { 'bad key!': 'x' } })).toEqual([{ code: 'bad_value', at: 'where.bad key!' }]);
    expect(problems({ where: { family: { nested: true } } })).toEqual([{ code: 'wrong_type', at: 'where.family' }]);
    expect(problems({ where: { family: [] } })).toEqual([{ code: 'too_few', at: 'where.family' }]);
    expect(problems({ variants: ['a', 'a'] })).toEqual([{ code: 'duplicate', at: 'variants.1' }]);
    expect(problems({ imports: [] })).toEqual([{ code: 'too_few', at: 'imports' }]);
    expect(problems({ sample: { size: 0, seed: 'x' } })).toEqual([{ code: 'bad_value', at: 'sample.size' }]);
    expect(problems({ sample: { size: 10 } })).toEqual([{ code: 'missing', at: 'sample.seed' }]);
    expect(problems({ sample: { size: 10, seed: '' } })).toEqual([{ code: 'missing', at: 'sample.seed' }]);
    expect(problems({ sample: { size: 1.5, seed: 'x' } })).toEqual([{ code: 'wrong_type', at: 'sample.size' }]);
  });

  it('keeps to its limits', () => {
    const many = Object.fromEntries(Array.from({ length: SLICE_LIMITS.whereKeys + 1 }, (_, i) => [`k${i}`, 1]));
    expect(problems({ where: many })).toEqual([{ code: 'too_many', at: 'where' }]);
    expect(problems({ ids: Array.from({ length: SLICE_LIMITS.ids + 1 }, (_, i) => `p-${i}`) })).toEqual([{ code: 'too_many', at: 'ids' }]);
    expect(problems({ sample: { size: SLICE_LIMITS.sampleSize + 1, seed: 'x' } })).toEqual([{ code: 'bad_value', at: 'sample.size' }]);
  });
});
