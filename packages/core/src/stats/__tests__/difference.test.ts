import { describe, expect, it } from 'vitest';
import { Z95 } from '../interval';
import { beyondChance, meanDifference, shareDifference } from '../difference';

describe('shareDifference', () => {
  it('is Newcombe\'s hybrid score interval: his own two examples to four places', () => {
    // Newcombe (1998), Table II, method 10.
    const a = shareDifference(56, 70, 48, 80);
    expect(a?.value).toBeCloseTo(0.2, 9);
    expect(a?.low).toBeCloseTo(0.0524, 4);
    expect(a?.high).toBeCloseTo(0.3339, 4);
    const b = shareDifference(9, 10, 3, 10);
    expect(b?.low).toBeCloseTo(0.1705, 4);
    expect(b?.high).toBeCloseTo(0.809, 4);
  });

  it('stays inside -1 to 1, takes half points, and has nothing to say about an empty side', () => {
    const all = shareDifference(10, 10, 0, 10);
    expect(all?.value).toBe(1);
    expect(all?.high).toBeLessThanOrEqual(1);
    for (const [x1, n1, x2, n2] of [[0, 3, 3, 3], [1, 50, 49, 50], [2, 2, 0, 9], [0, 1, 1, 1]] as const) {
      const d = shareDifference(x1, n1, x2, n2);
      expect(d?.low, `${x1}/${n1} ${x2}/${n2}`).toBeGreaterThanOrEqual(-1);
      expect(d?.high, `${x1}/${n1} ${x2}/${n2}`).toBeLessThanOrEqual(1);
    }
    expect(shareDifference(2.5, 5, 1, 4)?.value).toBeCloseTo(0.25, 9);
    expect(shareDifference(1, 0, 1, 2)).toBeNull();
    expect(shareDifference(1, 2, 0, 0)).toBeNull();
  });
});

describe('meanDifference', () => {
  it('is Welch\'s normal interval', () => {
    const d = meanDifference({ mean: 4, sd: 1, n: 25 }, { mean: 3.5, sd: 2, n: 16 });
    const se = Math.sqrt(1 / 25 + 4 / 16);
    expect(d).toEqual({ value: 0.5, low: 0.5 - Z95 * se, high: 0.5 + Z95 * se });
  });

  it('needs two values a side and a spread', () => {
    expect(meanDifference({ mean: 4, sd: 1, n: 1 }, { mean: 3, sd: 1, n: 9 })).toBeNull();
    expect(meanDifference({ mean: 4, sd: null, n: 9 }, { mean: 3, sd: 1, n: 9 })).toBeNull();
  });
});

describe('beyondChance', () => {
  it('is an interval that leaves out 0', () => {
    expect(beyondChance({ value: 0.2, low: 0.05, high: 0.33 })).toBe(true);
    expect(beyondChance({ value: -0.2, low: -0.3, high: -0.01 })).toBe(true);
    expect(beyondChance({ value: 0.1, low: -0.02, high: 0.2 })).toBe(false);
    expect(beyondChance({ value: 0, low: 0, high: 0.2 })).toBe(false);
  });
});
