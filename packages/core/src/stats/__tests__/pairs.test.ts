import { describe, expect, it } from 'vitest';
import { wilson } from '../interval';
import { bradleyTerry, bradleyTerryInterval, winMatrix, winRates, type PairOutcome } from '../pairs';

const AB: PairOutcome = { a: 'model-a', b: 'model-b', aWins: 6, bWins: 3, ties: 1, bothBad: 0 };

describe('winRates', () => {
  it('counts a tie as half a point for each, with a Wilson interval on the points', () => {
    const [a, b] = winRates([AB]);
    expect(a).toMatchObject({ variant: 'model-a', n: 10, wins: 6, losses: 3, ties: 1, rate: 0.65 });
    expect(b).toMatchObject({ variant: 'model-b', n: 10, wins: 3, losses: 6, ties: 1, rate: 0.35 });
    expect(a?.low).toBeCloseTo(wilson(6.5, 10)?.low as number, 10);
  });

  it('counts both bad as a draw, and adds up a variant\'s games against everyone', () => {
    const rates = winRates([
      { a: 'x', b: 'y', aWins: 1, bWins: 0, ties: 0, bothBad: 1 },
      { a: 'z', b: 'x', aWins: 2, bWins: 0, ties: 0, bothBad: 0 },
    ]);
    // x: won 1, drew 1 with y; lost 2 to z: (1 + 0.5) of 4.
    expect(rates.find((r) => r.variant === 'x')).toMatchObject({ n: 4, wins: 1, losses: 2, ties: 1, rate: 0.375 });
    expect(rates.map((r) => r.variant)).toEqual(['x', 'y', 'z']);
  });
});

describe('winMatrix', () => {
  it('gives each row\'s share of the points against each column, and nothing where they never met', () => {
    const { variants, share, n } = winMatrix([AB, { a: 'model-b', b: 'model-c', aWins: 2, bWins: 2, ties: 0, bothBad: 0 }]);
    expect(variants).toEqual(['model-a', 'model-b', 'model-c']);
    expect(share).toEqual([
      [null, 0.65, null],
      [0.35, null, 0.5],
      [null, 0.5, null],
    ]);
    expect(n[0]).toEqual([0, 10, 0]);
  });
});

describe('bradleyTerry', () => {
  it('gives two variants their share of the points', () => {
    const [a, b] = bradleyTerry([AB]);
    expect(a?.strength).toBeCloseTo(0.65, 8);
    expect(b?.strength).toBeCloseTo(0.35, 8);
  });

  it('gives a perfect cycle equal strengths', () => {
    const cycle = [
      { a: 'x', b: 'y', aWins: 2, bWins: 1, ties: 0, bothBad: 0 },
      { a: 'y', b: 'z', aWins: 2, bWins: 1, ties: 0, bothBad: 0 },
      { a: 'z', b: 'x', aWins: 2, bWins: 1, ties: 0, bothBad: 0 },
    ];
    for (const s of bradleyTerry(cycle)) expect(s.strength).toBeCloseTo(1 / 3, 8);
  });

  it('reaches the maximum-likelihood point: each variant\'s points equal its expected points', () => {
    const pairs: PairOutcome[] = [
      { a: 'x', b: 'y', aWins: 7, bWins: 2, ties: 1, bothBad: 0 },
      { a: 'y', b: 'z', aWins: 5, bWins: 5, ties: 0, bothBad: 2 },
      { a: 'x', b: 'z', aWins: 3, bWins: 4, ties: 0, bothBad: 0 },
    ];
    const p = new Map(bradleyTerry(pairs).map((s) => [s.variant, s.strength]));
    const rates = winRates(pairs);
    for (const rate of rates) {
      const expected = pairs.reduce((sum, pair) => {
        const games = pair.aWins + pair.bWins + pair.ties + pair.bothBad;
        if (pair.a === rate.variant) return sum + (games * (p.get(pair.a) as number)) / ((p.get(pair.a) as number) + (p.get(pair.b) as number));
        if (pair.b === rate.variant) return sum + (games * (p.get(pair.b) as number)) / ((p.get(pair.a) as number) + (p.get(pair.b) as number));
        return sum;
      }, 0);
      expect(rate.wins + rate.ties / 2).toBeCloseTo(expected, 6);
    }
    expect([...p.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
});

describe('bradleyTerryInterval', () => {
  it('is the same for the same seed, holds the point estimate, and narrows with more data', () => {
    const small = bradleyTerryInterval([AB], { samples: 300, seed: 's' });
    expect(bradleyTerryInterval([AB], { samples: 300, seed: 's' })).toEqual(small);
    for (const s of small) {
      expect(s.low).toBeLessThanOrEqual(s.strength);
      expect(s.high).toBeGreaterThanOrEqual(s.strength);
    }
    const tenfold = { ...AB, aWins: 60, bWins: 30, ties: 10 };
    const large = bradleyTerryInterval([tenfold], { samples: 300, seed: 's' });
    const width = (list: typeof small) => (list[0]?.high as number) - (list[0]?.low as number);
    expect(width(large)).toBeLessThan(width(small) / 2);
  });

  it('has nothing to rank without comparisons', () => {
    expect(bradleyTerryInterval([])).toEqual([]);
    expect(bradleyTerry([{ a: 'x', b: 'x', aWins: 3, bWins: 0, ties: 0, bothBad: 0 }])).toEqual([]);
  });
});
