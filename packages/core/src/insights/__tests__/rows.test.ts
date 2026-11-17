import { describe, expect, it } from 'vitest';
import { wilson } from '../../stats/interval';
import { insightRows } from '../rows';

describe('insightRows', () => {
  it('turns counts into shares with an interval each, keeping n', () => {
    const [row] = insightRows('share', [{ group: { 'field:family': 'ugc' }, n: 4, counts: { good: 3, bad: 1 } }]);
    expect(row).toMatchObject({ group: { 'field:family': 'ugc' }, n: 4, value: { good: 0.75, bad: 0.25 } });
    expect(row?.intervals?.good).toEqual(wilson(3, 4));
  });

  it('draws a distribution without intervals, and a frequency with them', () => {
    expect(insightRows('distribution', [{ group: {}, n: 3, counts: { '4': 2, '5': 1 } }])[0]).toEqual({ group: {}, n: 3, value: { '4': 2 / 3, '5': 1 / 3 } });
    expect(insightRows('frequency', [{ group: {}, n: 10, counts: { blur: 2 } }])[0]?.intervals?.blur).toEqual(wilson(2, 10));
  });

  it('gives a mean its interval, and an empty group no mean', () => {
    const [row] = insightRows('mean', [{ group: {}, n: 4, mean: 3.5, sd: 1 }]);
    expect(row?.value).toBe(3.5);
    expect(row?.low).toBeCloseTo(3.5 - 0.98, 2);
    expect(insightRows('mean', [{ group: {}, n: 0, mean: null, sd: null }])[0]).toEqual({ group: {}, n: 0, value: 0 });
  });

  it('gives a pair the variants\' win rates, the matrix and the ranking', () => {
    const [row] = insightRows('win_rate', [{ group: {}, n: 10, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 6, b_wins: 3, ties: 1, both_bad: 0 }] }], { seed: 'study:better' });
    expect(row?.value).toEqual({ 'model-a': 0.65, 'model-b': 0.35 });
    expect(row?.matrix).toEqual({ variants: ['model-a', 'model-b'], share: [[null, 0.65], [0.35, null]] });
    expect(row?.ranking?.map((r) => r.variant)).toEqual(['model-a', 'model-b']);
    expect(row?.ranking?.[0]?.strength).toBeCloseTo(0.65, 6);
    // The same seed draws the same interval.
    expect(insightRows('win_rate', [{ group: {}, n: 10, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 6, b_wins: 3, ties: 1, both_bad: 0 }] }], { seed: 'study:better' })[0]?.ranking).toEqual(row?.ranking);
  });

  it('lists the answers behind a group', () => {
    const entry = { task: 't', response: 'r', items: ['p-1'], variants: ['model-a'], outputs: [{ modality: 'text' as const, text: 'Merhaba' }], value: 'iyi', reviewer: 'ayse@example.com' };
    expect(insightRows('list', [{ group: {}, n: 1, entries: [entry] }])[0]).toEqual({ group: {}, n: 1, value: 1, entries: [entry] });
  });
});

describe('a mean with its median', () => {
  it('keeps the median the database gave, and has none when it gave none', () => {
    expect(insightRows('mean', [{ group: {}, n: 3, mean: 60, sd: 10, median: 55 }])[0]).toMatchObject({ value: 60, median: 55 });
    expect(insightRows('mean', [{ group: {}, n: 3, mean: 3, sd: 1 }])[0]).not.toHaveProperty('median');
    expect(insightRows('mean', [{ group: {}, n: 1, mean: 3, sd: null, median: null }])[0]).not.toHaveProperty('median');
  });
});

describe('a set\'s items against each other', () => {
  it('gives a ranking each variant\'s mean place with its interval, and keeps the counts', () => {
    // Four responses: m1 first three times and second once; m2 second three times and third once; m3 the rest.
    const items = { m1: { '1': 3, '2': 1 }, m2: { '2': 3, '3': 1 }, m3: { '1': 1, '3': 3 } };
    const [row] = insightRows('rank', [{ group: {}, n: 4, items }]);
    expect(row).toMatchObject({ n: 4, value: { m1: 1.25, m2: 2.25, m3: 2.5 }, tallies: items });
    expect(row?.intervals?.m1?.low).toBe(1);
    expect(row?.intervals?.m1?.high).toBeCloseTo(1.25 + (1.959963984540054 * 0.5) / 2, 9);
    expect(row?.intervals?.m3?.high).toBeLessThanOrEqual(3);
  });

  it('gives a best-worst each variant\'s score, best less worst over the times shown', () => {
    const items = { m1: { best: 6, worst: 1 }, m2: { best: 2, worst: 2 }, m3: { worst: 5 }, m4: {} };
    const [row] = insightRows('best_worst', [{ group: {}, n: 8, items }]);
    expect(row?.value).toEqual({ m1: 0.625, m2: 0, m3: -0.625, m4: 0 });
    expect(row?.intervals?.m1?.low).toBeGreaterThan(0);
    expect(row?.intervals?.m3?.high).toBeLessThan(0);
    expect(row?.intervals?.m4).toEqual({ low: 0, high: 0 });
    expect(row?.tallies).toBe(items);
  });
});

describe('a score per item', () => {
  const raw = {
    group: {},
    n: 4,
    scores: { original: { n: 4, mean: 97.5, sd: 5, median: 100 }, m1: { n: 4, mean: 60, sd: 20, median: 55 }, m2: { n: 3, mean: 40, sd: null, median: 40 } },
    reference: 'original',
    against: { m1: { n: 4, mean: -37.5, sd: 15 }, m2: { n: 3, mean: -55, sd: null } },
    reference_high: 3,
  };

  it('gives each variant its mean with an interval inside 0 to 100, its median and its n', () => {
    const [row] = insightRows('scores', [raw]);
    expect(row).toMatchObject({ n: 4, value: { original: 97.5, m1: 60, m2: 40 }, medians: { original: 100, m1: 55, m2: 40 }, counts: { original: 4, m1: 4, m2: 3 } });
    expect(row?.intervals?.original?.high).toBe(100);
    expect(row?.intervals?.m1?.low).toBeCloseTo(60 - (1.959963984540054 * 20) / 2, 9);
    // One score, or no spread given: no interval.
    expect(row?.intervals?.m2).toBeUndefined();
  });

  it('reads every other variant against the hidden reference, in the same answers', () => {
    const [row] = insightRows('scores', [raw]);
    expect(row).toMatchObject({ reference: 'original', referenceHigh: 3 });
    expect(row?.against?.m1).toMatchObject({ n: 4, value: -37.5 });
    expect(row?.against?.m1?.high).toBeCloseTo(-37.5 + (1.959963984540054 * 15) / 2, 9);
    expect(row?.against?.m2).toEqual({ n: 3, value: -55 });
    // Without a hidden reference there is nothing to read against.
    const [plain] = insightRows('scores', [{ ...raw, reference: null, against: {}, reference_high: null }]);
    expect(plain?.reference).toBeUndefined();
    expect(plain?.against).toBeUndefined();
  });
});

describe('agreement and labels picked together', () => {
  it('turn a coincidence matrix into alpha by the question\'s metric, keeping how many tasks it rests on', () => {
    const coincidences = [
      { a: '1', b: '1', weight: 2 },
      { a: '1', b: '3', weight: 1 },
      { a: '3', b: '1', weight: 1 },
      { a: '3', b: '3', weight: 2 },
    ];
    const [nominal] = insightRows('agreement', [{ group: {}, n: 6, units: 3, coincidences }]);
    const [interval] = insightRows('agreement', [{ group: {}, n: 6, units: 3, coincidences }], { metric: 'interval' });
    // Two values: nominal and interval differences are both 0 or the same constant, so alpha agrees.
    expect(nominal?.agreement?.units).toBe(3);
    expect(nominal?.agreement?.alpha).toBeCloseTo(interval?.agreement?.alpha ?? NaN, 9);
    expect(nominal?.agreement?.alpha).toBeCloseTo(1 - (2 / 6) / ((2 * 3 * 3) / 30), 9);
    const [none] = insightRows('agreement', [{ group: {}, n: 0, units: 0, coincidences: [] }]);
    expect(none).toEqual({ group: {}, n: 0, value: 0, agreement: { alpha: null, units: 0 } });
  });

  it('keep a multi\'s pairs of labels as the database counted them', () => {
    const together = [{ a: 'blur', b: 'noise', n: 4 }];
    expect(insightRows('cooccurrence', [{ group: {}, n: 10, together }])[0]).toEqual({ group: {}, n: 10, value: 1, together });
  });
});
