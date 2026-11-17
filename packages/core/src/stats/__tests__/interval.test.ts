import { describe, expect, it } from 'vitest';
import { meanInterval, wilson } from '../interval';

describe('wilson', () => {
  it('matches the textbook values', () => {
    // 5 of 10: centre 0.5, half width 1.96·√(0.025 + 0.0096)/1.3841 = 0.2634.
    const half = wilson(5, 10);
    expect(half?.low).toBeCloseTo(0.2366, 4);
    expect(half?.high).toBeCloseTo(0.7634, 4);
    // 0 of 10 and 10 of 10: the interval stays inside 0 to 1, unlike p ± z·se, which would give 0 to 0.
    expect(wilson(0, 10)).toEqual({ low: 0, high: expect.closeTo(0.2775, 4) });
    expect(wilson(10, 10)).toEqual({ low: expect.closeTo(0.7225, 4), high: expect.closeTo(1, 12) });
  });

  it('takes half points, and says nothing without data', () => {
    const tie = wilson(6.5, 10);
    expect(tie?.low).toBeLessThan(0.65);
    expect(tie?.high).toBeGreaterThan(0.65);
    expect(wilson(0, 0)).toBeNull();
    expect(wilson(11, 10)).toBeNull();
  });
});

describe('meanInterval', () => {
  it('is the mean ± 1.96 standard errors, and needs two values', () => {
    // Mean 3, sd 1, four values: the standard error is 0.5.
    expect(meanInterval(3, 1, 4)?.low).toBeCloseTo(3 - 0.98, 2);
    expect(meanInterval(3, 1, 4)?.high).toBeCloseTo(3 + 0.98, 2);
    expect(meanInterval(3, 0, 1)).toBeNull();
  });
});
