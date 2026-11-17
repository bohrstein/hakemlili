import { describe, expect, it } from 'vitest';
import { AGREEMENT_MIN_UNITS, agreementLevel, coincidences, krippendorffAlpha } from '../agreement';

/** Krippendorff (2011), "Computing Krippendorff's Alpha-Reliability": four coders, twelve units, missing values left out. */
const N = null;
const CODERS = [
  [1, 2, 3, 3, 2, 1, 4, 1, 2, N, N, N],
  [1, 2, 3, 3, 2, 2, 4, 1, 2, 5, N, 3],
  [N, 3, 3, 3, 2, 3, 4, 2, 2, 5, 1, N],
  [1, 2, 3, 3, 2, 4, 4, 1, 2, 5, 1, N],
];
const UNITS = Array.from({ length: 12 }, (_, unit) => CODERS.map((coder) => coder[unit]).filter((value): value is number => value !== null));

describe('krippendorffAlpha', () => {
  it('gives his worked example\'s alphas: 0.743 nominal and 0.849 interval, over 40 pairable values', () => {
    const matrix = coincidences(UNITS);
    expect(krippendorffAlpha(matrix, 'nominal')?.alpha).toBeCloseTo(0.743, 3);
    expect(krippendorffAlpha(matrix, 'interval')?.alpha).toBeCloseTo(0.849, 3);
    expect(krippendorffAlpha(matrix, 'nominal')?.values).toBe(40);
  });

  it('is 1 when every task is answered alike, and below 0 when answers disagree more than chance', () => {
    expect(krippendorffAlpha(coincidences([['a', 'a'], ['b', 'b'], ['a', 'a', 'a']]), 'nominal')?.alpha).toBe(1);
    expect(krippendorffAlpha(coincidences([['a', 'b'], ['b', 'a'], ['a', 'b']]), 'nominal')?.alpha).toBeLessThan(0);
  });

  it('says nothing without two pairable values, or when every answer is the same', () => {
    expect(krippendorffAlpha(coincidences([['a'], ['b']]), 'nominal')).toBeNull();
    expect(krippendorffAlpha([], 'interval')).toBeNull();
    expect(krippendorffAlpha(coincidences([['a', 'a'], ['a', 'a']]), 'nominal')).toBeNull();
  });
});

describe('coincidences', () => {
  it('weighs every ordered pair of two answers of a task by 1 / (answers - 1), and leaves single answers out', () => {
    const matrix = coincidences([[1, 2, 2], [3]]);
    expect(matrix.sort((x, y) => `${x.a}${x.b}`.localeCompare(`${y.a}${y.b}`))).toEqual([
      { a: '1', b: '2', weight: 1 },
      { a: '2', b: '1', weight: 1 },
      { a: '2', b: '2', weight: 1 },
    ]);
  });
});

describe('agreementLevel', () => {
  it('reads alpha as Krippendorff does', () => {
    expect([0.95, 0.8, 0.79, 0.667, 0.66, -0.1].map(agreementLevel)).toEqual(['high', 'high', 'tentative', 'tentative', 'low', 'low']);
    expect(AGREEMENT_MIN_UNITS).toBe(10);
  });
});
