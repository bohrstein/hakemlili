import { describe, expect, it } from 'vitest';
import { presetForm } from '../../forms/presets';
import { insightRows, type RawInsightRow } from '../rows';
import { NOT_ENOUGH_BELOW, SLIDER_BINS, compare, directional, endsLines, headline, isPlainMeasure, notEnough, picksSetItems, rankLines, scoreLines, segments, significance, sliderBin, spreadKeys, spreadName, togetherLines } from '../summary';

describe('a question\'s summary', () => {
  const pair: RawInsightRow = { group: {}, n: 10, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 6, b_wins: 3, ties: 1, both_bad: 0 }] };

  it('heads a win rate with the variant that wins most, its interval and n', () => {
    const [row] = insightRows('win_rate', [pair]);
    expect(headline('win_rate', row)).toMatchObject({ key: 'model-a', value: 0.65, n: 10 });
    expect(headline('win_rate', row)?.low).toBeLessThan(0.65);
  });

  it('splits a pair into the first variant\'s wins, the draws and the second\'s, adding up to the whole', () => {
    const split = segments('win_rate', pair, presetForm('ab_tie', { locale: 'tr' }).questions[0] as never);
    expect(split).toEqual([
      { key: 'model-a', share: 0.6, look: 'ink' },
      { key: 'draw', share: 0.1, look: 'grey' },
      { key: 'model-b', share: 0.3, look: 'outlined' },
    ]);
    expect(split.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 10);
    // "Both bad" is a draw too: neither side won.
    const withBothBad: RawInsightRow = { group: {}, n: 10, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 5, b_wins: 2, ties: 1, both_bad: 2 }] };
    expect(segments('win_rate', withBothBad, presetForm('ab_tie', { locale: 'tr' }).questions[0] as never).map((s) => s.share)).toEqual([0.5, 0.3, 0.2]);
  });

  it('splits a choice of up to three options in the form\'s order, and nothing else', () => {
    const binary = presetForm('binary', { locale: 'tr' }).questions[0];
    const raw: RawInsightRow = { group: {}, n: 4, counts: { bad: 1, good: 3 } };
    expect(segments('share', raw, binary as never).map((s) => [s.key, s.share, s.look])).toEqual([
      ['good', 0.75, 'ink'],
      ['bad', 0.25, 'grey'],
    ]);
    expect(segments('frequency', { group: {}, n: 4, counts: { a: 1 } }, binary as never)).toEqual([]);
    // Four options are bars, not one split bar.
    const four = { ...binary, options: ['a', 'b', 'c', 'd'].map((key) => ({ key, label: key })) };
    expect(segments('share', { group: {}, n: 4, counts: { a: 1, b: 1, c: 1, d: 1 } }, four as never)).toEqual([]);
  });

  it('compares a group with the whole, in points', () => {
    const [overall] = insightRows('share', [{ group: {}, n: 4, counts: { good: 3, bad: 1 } }]);
    const [group] = insightRows('share', [{ group: { 'field:family': 'ugc' }, n: 2, counts: { good: 2 } }]);
    const top = headline('share', overall);
    expect(compare(group as never, top?.key ?? null, top).difference).toBeCloseTo(0.25, 10);
    expect(compare({ group: {}, n: 0, value: {} }, 'good', top)).toEqual({ value: null, difference: null });
  });

  it('calls fewer than thirty responses directional', () => {
    expect(directional(29)).toBe(true);
    expect(directional(30)).toBe(false);
  });
});

describe('the bars under a mean', () => {
  it('are each value of a scale, and the tens of a slider with 90 to 100 in the last', () => {
    expect(spreadKeys({ type: 'scale', min: 1, max: 5 })).toEqual(['1', '2', '3', '4', '5']);
    expect(spreadKeys({ type: 'slider', min: 0, max: 100 })).toEqual(['0', '10', '20', '30', '40', '50', '60', '70', '80', '90']);
    expect(spreadKeys({ type: 'choice' })).toBeNull();
    expect(spreadKeys({ type: 'scale', min: null, max: null })).toBeNull();
  });

  it('count a slider\'s answer under the ten it is in, as the database does', () => {
    expect([0, 9, 10, 55, 89, 90, 99, 100].map(sliderBin)).toEqual(['0', '0', '10', '50', '80', '90', '90', '90']);
    expect(SLIDER_BINS.at(-1)).toEqual({ key: '90', from: 90, to: 100 });
  });

  it('are named by their range for a slider, and as they are for a scale', () => {
    expect(spreadName('slider', '50')).toBe('50–59');
    expect(spreadName('slider', '90')).toBe('90–100');
    expect(spreadName('scale', '4')).toBe('4');
    expect(spreadName('slider', 'other')).toBe('other');
  });
});

describe('a set\'s pick', () => {
  it('has no split bar: its counts are by variant, not by option', () => {
    const three = presetForm('best_of_n', { locale: 'tr', size: 3 }).questions[0];
    expect(segments('share', { group: {}, n: 6, counts: { 'model-a': 3, 'model-b': 2, 'model-c': 1 } }, three as never)).toEqual([]);
  });
});

describe('a ranking\'s and a best-worst\'s headline', () => {
  it('is the variant with the lowest mean place, and the one with the highest score', () => {
    const [ranked] = insightRows('rank', [{ group: {}, n: 4, items: { m1: { '2': 4 }, m2: { '1': 3, '3': 1 }, m3: { '1': 1, '3': 3 } } }]);
    expect(headline('rank', ranked)).toMatchObject({ key: 'm2', value: 1.5, n: 4 });
    const [scored] = insightRows('best_worst', [{ group: {}, n: 4, items: { m1: { best: 1, worst: 3 }, m2: { best: 3 }, m3: { worst: 1 } } }]);
    expect(headline('best_worst', scored)).toMatchObject({ key: 'm2', value: 0.75, n: 4 });
  });
});

describe('a ranking\'s and a best-worst\'s table', () => {
  it('lists a ranking\'s variants by mean place with their share of the duels, and one nobody ranked last', () => {
    const [ranked] = insightRows('rank', [{ group: {}, n: 2, items: { m1: { '1': 2 }, m2: { '2': 1, '3': 1 }, m3: { '2': 1, '3': 1 } } }]);
    const [duels] = insightRows('win_rate', [{ group: {}, n: 2, pairs: [{ a: 'm1', b: 'm2', a_wins: 2, b_wins: 0, ties: 0, both_bad: 0 }, { a: 'm1', b: 'm3', a_wins: 2, b_wins: 0, ties: 0, both_bad: 0 }, { a: 'm2', b: 'm3', a_wins: 1, b_wins: 1, ties: 0, both_bad: 0 }] }]);
    const lines = rankLines(ranked, duels, ['m3', 'm2', 'm1', 'm4']);
    expect(lines.map((line) => [line.variant, line.mean, line.first, line.duels])).toEqual([
      ['m1', 1, 2, 1],
      ['m2', 2.5, 0, 0.25],
      ['m3', 2.5, 0, 0.25],
      ['m4', null, 0, null],
    ]);
    expect(rankLines(ranked, undefined)[0]).toMatchObject({ variant: 'm1', duels: null });
    expect(rankLines(undefined, undefined, ['m1'])).toEqual([{ variant: 'm1', n: 0, mean: null, first: 0, duels: null }]);
  });

  it('lists a best-worst\'s variants by score, one never named at 0', () => {
    const [scored] = insightRows('best_worst', [{ group: {}, n: 4, items: { m1: { best: 1, worst: 3 }, m2: { best: 3 } } }]);
    expect(endsLines(scored, ['m1', 'm2', 'm3']).map((line) => [line.variant, line.score, line.best, line.worst, line.n])).toEqual([
      ['m2', 0.75, 3, 0, 4],
      ['m3', 0, 0, 0, 4],
      ['m1', -0.5, 1, 3, 4],
    ]);
    expect(endsLines(undefined, ['m1'])).toEqual([]);
  });

  it('knows which measures are plain numbers and which are shares', () => {
    expect((['mean', 'rank', 'best_worst', 'scores', 'share', 'win_rate', 'frequency', 'distribution', 'list'] as const).filter(isPlainMeasure)).toEqual(['mean', 'rank', 'best_worst', 'scores']);
  });
});

describe('a score per item\'s summary', () => {
  const raw = {
    group: {},
    n: 4,
    scores: { original: { n: 4, mean: 97.5, sd: 5, median: 100 }, m1: { n: 4, mean: 60, sd: 20, median: 55 }, m2: { n: 4, mean: 72, sd: 10, median: 70 } },
    reference: 'original',
    against: { m1: { n: 4, mean: -37.5, sd: 15 }, m2: { n: 4, mean: -25.5, sd: 8 } },
    reference_high: 4,
  };

  it('is headed by the best variant that is not the hidden reference', () => {
    const [row] = insightRows('scores', [raw]);
    expect(headline('scores', row)).toMatchObject({ key: 'm2', value: 72, n: 4 });
    const [plain] = insightRows('scores', [{ ...raw, reference: null, against: {}, reference_high: null }]);
    expect(headline('scores', plain)).toMatchObject({ key: 'original', value: 97.5 });
  });

  it('lists every variant by mean, the hidden reference marked, and one nobody scored last', () => {
    const [row] = insightRows('scores', [raw]);
    const lines = scoreLines(row, ['m1', 'original', 'm2', 'm3']);
    expect(lines.map((line) => [line.variant, line.mean, line.median, line.reference, line.against?.value ?? null, line.n])).toEqual([
      ['original', 97.5, 100, true, null, 4],
      ['m2', 72, 70, false, -25.5, 4],
      ['m1', 60, 55, false, -37.5, 4],
      ['m3', null, null, false, null, 0],
    ]);
    expect(lines[1]?.against?.low).toBeLessThan(-25.5);
    expect(lines[0]?.high).toBe(100);
    expect(scoreLines(undefined, ['m1'])).toEqual([{ variant: 'm1', n: 0, mean: null, median: null, reference: false, against: null }]);
  });
});

describe('the honesty labels', () => {
  it('say a pair\'s lead is not beyond chance while the leader\'s interval holds a half', () => {
    const close = insightRows('win_rate', [{ group: {}, n: 20, pairs: [{ a: 'm1', b: 'm2', a_wins: 11, b_wins: 9, ties: 0, both_bad: 0 }] }])[0];
    const clear = insightRows('win_rate', [{ group: {}, n: 100, pairs: [{ a: 'm1', b: 'm2', a_wins: 70, b_wins: 30, ties: 0, both_bad: 0 }] }])[0];
    expect(significance('win_rate', headline('win_rate', close))).toBe('not_significant');
    expect(significance('win_rate', headline('win_rate', clear))).toBe('significant');
    // Only a win rate is read so; a headline without an interval has nothing to say.
    expect(significance('share', headline('share', insightRows('share', [{ group: {}, n: 10, counts: { good: 9, bad: 1 } }])[0]))).toBeNull();
    expect(significance('win_rate', { key: 'm1', value: 0.6, n: 1 })).toBeNull();
    // A half at the very edge of the interval is still in it.
    expect(significance('win_rate', { key: 'm1', value: 0.6, low: 0.5, high: 0.7, n: 40 })).toBe('not_significant');
    expect(significance('win_rate', { key: 'm1', value: 0.6, low: 0.501, high: 0.7, n: 40 })).toBe('significant');
    expect(significance('win_rate', null)).toBeNull();
  });

  it('call fewer than five answers not enough to show a number', () => {
    expect(NOT_ENOUGH_BELOW).toBe(5);
    expect([0, 4, 5, 30].map(notEnough)).toEqual([true, true, false, false]);
  });
});

describe('labels picked together', () => {
  it('are the most frequent pairs first, each with its share of all responses', () => {
    const [row] = insightRows('cooccurrence', [{ group: {}, n: 20, together: [{ a: 'blur', b: 'noise', n: 3 }, { a: 'hands', b: 'noise', n: 6 }, { a: 'blur', b: 'hands', n: 3 }] }]);
    expect(togetherLines(row)).toEqual([
      { a: 'hands', b: 'noise', n: 6, share: 0.3 },
      { a: 'blur', b: 'hands', n: 3, share: 0.15 },
      { a: 'blur', b: 'noise', n: 3, share: 0.15 },
    ]);
    expect(togetherLines(row, 1)).toHaveLength(1);
    expect(togetherLines(undefined)).toEqual([]);
    expect(togetherLines({ group: {}, n: 0, value: 0, together: [] })).toEqual([]);
  });
});

describe('picksSetItems', () => {
  it('is a choice among three or more item slots, and nothing else', () => {
    expect(picksSetItems(presetForm('best_of_n', { locale: 'tr' }).questions[0] as never)).toBe(true);
    expect(picksSetItems(presetForm('ab_tie', { locale: 'tr' }).questions[0] as never)).toBe(false);
    expect(picksSetItems(presetForm('classify', { locale: 'tr' }).questions[0] as never)).toBe(false);
    expect(picksSetItems({ type: 'scale' })).toBe(false);
  });
});
