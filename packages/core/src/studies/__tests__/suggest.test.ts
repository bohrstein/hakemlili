import { describe, expect, it } from 'vitest';
import { suggestForm, suggestedPair, suggestedSet } from '../suggest';

const v = (variant: string, items: number) => ({ variant, items });

describe('suggestedPair', () => {
  it('takes the two variants with the most items, ties in byte order', () => {
    expect(suggestedPair([v('model-c', 3), v('model-a', 10), v('model-b', 10)])).toEqual(['model-a', 'model-b']);
    expect(suggestedPair([v('model-b', 4), v('model-a', 9)])).toEqual(['model-a', 'model-b']);
    expect(suggestedPair([v('Z', 5), v('a', 5)])).toEqual(['Z', 'a']);
  });

  it('has no pair below two variants', () => {
    expect(suggestedPair([])).toBeNull();
    expect(suggestedPair([v('model-a', 9)])).toBeNull();
  });
});

describe('suggestForm', () => {
  it('suggests A/B when two variants share cases', () => {
    expect(suggestForm({ variants: [v('model-a', 12), v('model-b', 12)], sharedCases: 12, roles: ['prompt'] })).toEqual({
      preset: 'ab_tie',
      layout: 'pair',
      pairing: { compare: ['model-a', 'model-b'] },
      reason: 'shared_cases',
    });
  });

  it('compares against the reference when the items carry one', () => {
    expect(suggestForm({ variants: [v('model-a', 2), v('model-b', 2)], sharedCases: 2, roles: ['reference'] })).toMatchObject({ preset: 'ref_closer', layout: 'pair' });
  });

  it('does not suggest a pair for variants that share no case', () => {
    expect(suggestForm({ variants: [v('model-a', 2), v('model-b', 2)], sharedCases: 0, roles: [] })).toEqual({ preset: 'rating', layout: 'single', reason: 'plain' });
    expect(suggestForm({ variants: [v('model-a', 2), v('model-b', 2)], sharedCases: null, roles: [] }).layout).toBe('single');
    expect(suggestForm({ variants: [v('model-a', 2)], sharedCases: 5, roles: [] }).layout).toBe('single');
  });

  it('rates single items against a reference, or plainly', () => {
    expect(suggestForm({ variants: [], sharedCases: null, roles: ['prompt', 'reference'] })).toEqual({ preset: 'ref_rating', layout: 'single', reason: 'reference' });
    expect(suggestForm({ variants: [], sharedCases: null, roles: [] })).toEqual({ preset: 'rating', layout: 'single', reason: 'plain' });
  });
});

describe('suggestedSet', () => {
  const counts = [{ variant: 'm-small', items: 2 }, { variant: 'm-b', items: 9 }, { variant: 'm-a', items: 9 }, { variant: 'm-mid', items: 5 }, { variant: 'm-tiny', items: 1 }];

  it('takes the variants with the most items, ties in byte order, as many as asked for inside a set\'s limits', () => {
    expect(suggestedSet(counts, 4)).toEqual(['m-a', 'm-b', 'm-mid', 'm-small']);
    expect(suggestedSet(counts, 3)).toEqual(['m-a', 'm-b', 'm-mid']);
    expect(suggestedSet(counts, 2)).toEqual(['m-a', 'm-b', 'm-mid']);
    expect(suggestedSet(counts, 8)).toHaveLength(5);
  });

  it('has nothing to suggest below three variants', () => {
    expect(suggestedSet(counts.slice(0, 2), 4)).toBeNull();
  });
});
