import { describe, expect, it } from 'vitest';
import { presetForm } from '../../forms/presets';
import { insightRows } from '../rows';
import { bestVariant, variantAsk, variantColumn } from '../variants';

const q = (key: Parameters<typeof presetForm>[0], layout?: 'single' | 'pair' | 'set') => presetForm(key, { locale: 'tr', ...(layout ? { layout } : {}) }).questions[0] as never;

describe('variantAsk', () => {
  it('asks a single item\'s study by variant, a pair\'s and a set\'s in the whole, each in its card\'s measure', () => {
    expect(variantAsk(q('binary'), 'single')).toEqual({ measure: 'share', byVariant: true });
    expect(variantAsk(q('rating'), 'single')).toEqual({ measure: 'mean', byVariant: true });
    expect(variantAsk(q('ab_tie'), 'pair')).toEqual({ measure: 'win_rate', byVariant: false });
    expect(variantAsk(q('ranking'), 'set')).toEqual({ measure: 'rank', byVariant: false });
    expect(variantAsk(q('multi_ref'), 'set')).toEqual({ measure: 'scores', byVariant: false });
    expect(variantAsk(q('comment'), 'single')).toBeNull();
  });
});

describe('variantColumn', () => {
  it('reads a share by variant as the share of the option chosen most over the whole study', () => {
    const rows = insightRows('share', [
      { group: { variant: 'm1' }, n: 10, counts: { good: 8, bad: 2 } },
      { group: { variant: 'm2' }, n: 30, counts: { good: 12, bad: 18 } },
      { group: { variant: null }, n: 4, counts: { good: 4 } },
    ]);
    // Over the study 24 good and 20 bad: the column is good's share.
    const column = variantColumn({ measure: 'share', byVariant: true }, rows);
    expect(column).toEqual({ key: 'good', values: { m1: { value: 0.8, n: 10 }, m2: { value: 0.4, n: 30 } }, better: 'higher' });
    expect(bestVariant(column)).toBe('m1');
  });

  it('weighs each variant by its answers when it finds the option chosen most', () => {
    // m1: 2 answers, both good; m2: 40 answers, 10 good. Over the study bad is chosen most (30 to 12).
    const rows = insightRows('share', [
      { group: { variant: 'm1' }, n: 2, counts: { good: 2 } },
      { group: { variant: 'm2' }, n: 40, counts: { good: 10, bad: 30 } },
    ]);
    expect(variantColumn({ measure: 'share', byVariant: true }, rows)).toMatchObject({ key: 'bad', values: { m1: { value: 0, n: 2 }, m2: { value: 0.75, n: 40 } } });
  });

  it('reads a mean by variant, and leaves out a variant with no answer', () => {
    const rows = insightRows('mean', [
      { group: { variant: 'm1' }, n: 4, mean: 3.5, sd: 1 },
      { group: { variant: 'm2' }, n: 0, mean: null, sd: null },
    ]);
    expect(variantColumn({ measure: 'mean', byVariant: true }, rows).values).toEqual({ m1: { value: 3.5, n: 4 } });
  });

  it('reads a pair\'s or a set\'s whole per variant, a place being better the lower it is', () => {
    const rank = insightRows('rank', [{ group: {}, n: 2, items: { m1: { '1': 2 }, m2: { '2': 2 }, m3: { '3': 2 } } }]);
    const column = variantColumn({ measure: 'rank', byVariant: false }, rank);
    expect(column.values).toEqual({ m1: { value: 1, n: null }, m2: { value: 2, n: null }, m3: { value: 3, n: null } });
    expect(bestVariant(column)).toBe('m1');
    const scores = insightRows('scores', [{ group: {}, n: 2, scores: { m1: { n: 2, mean: 40, sd: 0, median: 40 }, m2: { n: 2, mean: 70, sd: 0, median: 70 } }, reference: null, against: {}, reference_high: null }]);
    expect(variantColumn({ measure: 'scores', byVariant: false }, scores).values).toEqual({ m1: { value: 40, n: 2 }, m2: { value: 70, n: 2 } });
  });

  it('names no best variant when two share the top, or there is only one', () => {
    expect(bestVariant({ key: null, values: { m1: { value: 0.5, n: 1 }, m2: { value: 0.5, n: 1 } }, better: 'higher' })).toBeNull();
    expect(bestVariant({ key: null, values: { m1: { value: 0.5, n: 1 } }, better: 'higher' })).toBeNull();
    expect(variantColumn({ measure: 'share', byVariant: true }, [])).toEqual({ key: null, values: {}, better: 'higher' });
  });
});
