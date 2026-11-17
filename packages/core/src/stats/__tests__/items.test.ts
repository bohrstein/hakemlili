import { describe, expect, it } from 'vitest';
import { Z95 } from '../interval';
import { bestWorstScores, meanRanks } from '../items';

describe('meanRanks', () => {
  it('is each variant\'s mean place, the best first, with how often it was first', () => {
    // Five rankings of three: m2 first four times.
    const ranks = meanRanks({ m1: { '1': 1, '2': 3, '3': 1 }, m2: { '1': 4, '3': 1 }, m3: { '2': 2, '3': 3 } });
    expect(ranks.map((r) => [r.variant, r.n, r.mean, r.first])).toEqual([
      ['m2', 5, 1.4, 4],
      ['m1', 5, 2, 1],
      ['m3', 5, 2.6, 0],
    ]);
  });

  it('gives a normal interval from the spread of the places, inside the places there are', () => {
    const [top, , last] = meanRanks({ m1: { '1': 1, '2': 3, '3': 1 }, m2: { '1': 4, '3': 1 }, m3: { '2': 2, '3': 3 } });
    // m2's places: 1 1 1 1 3. Sample sd sqrt(0.8).
    const half = (Z95 * Math.sqrt(0.8)) / Math.sqrt(5);
    expect(top?.low).toBe(1);
    expect(top?.high).toBeCloseTo(1.4 + half, 9);
    expect(last?.high).toBe(3);
    expect(last?.low).toBeCloseTo(2.6 - (Z95 * Math.sqrt(0.3)) / Math.sqrt(5), 9);
  });

  it('has no interval from one ranking, leaves out a variant nobody placed, and keeps byte order between equals', () => {
    expect(meanRanks({ b: { '1': 1 }, a: { '1': 1 }, ghost: {} })).toEqual([
      { variant: 'a', n: 1, mean: 1, first: 1 },
      { variant: 'b', n: 1, mean: 1, first: 1 },
    ]);
    expect(meanRanks({})).toEqual([]);
  });
});

describe('bestWorstScores', () => {
  it('is times best less times worst over the times shown, the highest first', () => {
    const scores = bestWorstScores({ m1: { best: 1, worst: 5 }, m2: { best: 7 }, m3: { best: 2, worst: 2 }, m4: { worst: 3 } }, 10);
    expect(scores.map((s) => [s.variant, s.best, s.worst, s.score])).toEqual([
      ['m2', 7, 0, 0.7],
      ['m3', 2, 2, 0],
      ['m4', 0, 3, -0.3],
      ['m1', 1, 5, -0.4],
    ]);
  });

  it('gives the interval of a mean of +1, 0 and -1, inside -1 to 1', () => {
    const [always, mixed] = bestWorstScores({ always: { best: 4 }, mixed: { best: 2, worst: 1 } }, 4);
    // Always the best: no spread, so the interval is the point.
    expect(always).toMatchObject({ score: 1, low: 1, high: 1 });
    // +1 +1 -1 0: mean 0.25, sample variance (3 - 4 * 0.0625) / 3.
    const half = (Z95 * Math.sqrt(2.75 / 3)) / 2;
    expect(mixed?.score).toBe(0.25);
    expect(mixed?.low).toBeCloseTo(0.25 - half, 9);
    expect(mixed?.high).toBe(1);
  });

  it('says nothing of a set nobody answered, and has no interval from one answer', () => {
    expect(bestWorstScores({ m1: {} }, 0)).toEqual([{ variant: 'm1', n: 0, best: 0, worst: 0, score: 0 }]);
    expect(bestWorstScores({ m1: { best: 1 } }, 1)).toEqual([{ variant: 'm1', n: 1, best: 1, worst: 0, score: 1 }]);
  });
});
