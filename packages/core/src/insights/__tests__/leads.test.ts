import { describe, expect, it } from 'vitest';
import { shareDifference } from '../../stats/difference';
import { LEAD_MIN, leads } from '../leads';
import type { RawInsightRow } from '../rows';

describe('leads', () => {
  // 200 answers, 120 good. ugc: 45 of 60 good (75 %); product: 75 of 140 (54 %); a tiny group of 8, all good.
  const whole: RawInsightRow = { group: {}, n: 200, counts: { good: 120, bad: 80 } };
  const family: RawInsightRow[] = [
    { group: { 'field:family': 'ugc' }, n: 60, counts: { good: 45, bad: 15 } },
    { group: { 'field:family': 'product' }, n: 140, counts: { good: 75, bad: 65 } },
  ];
  const tiny: RawInsightRow[] = [{ group: { 'field:lang': 'en' }, n: 8, counts: { good: 8 } }];

  it('sets each group against the rest of the answers, and keeps what leaves chance behind, the largest first', () => {
    const found = leads('share', 'good', whole, [{ dimension: 'field:family', rows: family }, { dimension: 'field:lang', rows: tiny }]);
    expect(found.map((lead) => [lead.group, lead.n, lead.restN])).toEqual([
      ['ugc', 60, 140],
      ['product', 140, 60],
    ]);
    expect(found[0]?.value).toBe(0.75);
    expect(found[0]?.rest).toBeCloseTo(75 / 140, 9);
    expect(found[0]?.difference).toEqual(shareDifference(45, 60, 75, 140));
    expect(found[1]?.difference.value).toBeCloseTo(-(0.75 - 75 / 140), 9);
  });

  it('puts the largest difference first, whichever way it goes', () => {
    // A lower group by 30 points comes before a higher one by 20.
    const rows: RawInsightRow[] = [
      { group: { 'field:topic': 'iade' }, n: 50, counts: { good: 15, bad: 35 } },
      { group: { 'field:topic': 'fatura' }, n: 60, counts: { good: 48, bad: 12 } },
    ];
    const found = leads('share', 'good', whole, [{ dimension: 'field:topic', rows }]);
    expect(found.map((lead) => lead.group)).toEqual(['iade', 'fatura']);
    expect(found[0]?.difference.value).toBeLessThan(0);
    expect(Math.abs(found[0]?.difference.value ?? 0)).toBeGreaterThan(Math.abs(found[1]?.difference.value ?? 0));
  });

  it('needs enough answers on both sides, and an interval that leaves out 0', () => {
    expect(LEAD_MIN).toBe(30);
    expect(leads('share', 'good', whole, [{ dimension: 'field:lang', rows: tiny }])).toEqual([]);
    const even: RawInsightRow[] = [{ group: { 'field:family': 'ugc' }, n: 100, counts: { good: 61, bad: 39 } }];
    expect(leads('share', 'good', whole, [{ dimension: 'field:family', rows: even }])).toEqual([]);
    expect(leads('share', 'good', whole, [{ dimension: 'field:family', rows: family }], { min: 61 })).toEqual([]);
    expect(leads('share', 'good', whole, [{ dimension: 'field:family', rows: family }], { limit: 1 })).toHaveLength(1);
  });

  it('reads a mean against the rest from sums, as if the rest had been asked for', () => {
    // Group: 40 answers, mean 4, sd 1. Rest: 60 answers, mean 3, sd 1.2. The whole is the two together.
    const group = { n: 40, mean: 4, sd: 1 };
    const rest = { n: 60, mean: 3, sd: 1.2 };
    const n = 100;
    const mean = (group.mean * group.n + rest.mean * rest.n) / n;
    const squares = group.sd ** 2 * (group.n - 1) + group.n * group.mean ** 2 + rest.sd ** 2 * (rest.n - 1) + rest.n * rest.mean ** 2;
    const sd = Math.sqrt((squares - n * mean * mean) / (n - 1));
    const [lead] = leads('mean', null, { group: {}, n, mean, sd }, [{ dimension: 'import', rows: [{ group: { import: 'Kasım' }, n: 40, mean: 4, sd: 1 }] }]);
    expect(lead?.group).toBe('Kasım');
    expect(lead?.rest).toBeCloseTo(3, 9);
    expect(lead?.difference.value).toBeCloseTo(1, 9);
    expect(lead?.difference.high).toBeCloseTo(1 + 1.959963984540054 * Math.sqrt(1 / 40 + 1.44 / 60), 6);
  });

  it('reads a win rate as the variant\'s points, a draw being half, in the group and in the rest', () => {
    const pair = (aWins: number, bWins: number, ties: number) => [{ a: 'm1', b: 'm2', a_wins: aWins, b_wins: bWins, ties, both_bad: 0 }];
    const all: RawInsightRow = { group: {}, n: 200, pairs: pair(110, 70, 20) };
    const group: RawInsightRow = { group: { reviewer: 'a@x.test' }, n: 60, pairs: pair(50, 6, 4) };
    const [lead] = leads('win_rate', 'm1', all, [{ dimension: 'reviewer', rows: [group] }]);
    expect(lead?.value).toBeCloseTo(52 / 60, 9);
    expect(lead?.rest).toBeCloseTo(68 / 140, 9);
    expect(lead?.difference).toEqual(shareDifference(52, 60, 68, 140));
    // The other variant's points mirror them.
    expect(leads('win_rate', 'm2', all, [{ dimension: 'reviewer', rows: [group] }])[0]?.difference.value).toBeCloseTo(-lead!.difference.value, 9);
  });

  it('has no lead for a measure it does not read, or without the whole', () => {
    expect(leads('list', null, whole, [{ dimension: 'field:family', rows: family }])).toEqual([]);
    expect(leads('rank', 'm1', whole, [{ dimension: 'field:family', rows: family }])).toEqual([]);
    expect(leads('share', 'good', undefined, [{ dimension: 'field:family', rows: family }])).toEqual([]);
    expect(leads('share', null, whole, [{ dimension: 'field:family', rows: family }])).toEqual([]);
  });
});
