import { describe, expect, it } from 'vitest';
import { presetForm } from '../../forms/presets';
import { SEGMENT_KEYS, agreementMetric, measuresFor, parseInsightQuery, segmentOf } from '../query';

const STUDY = '7d1f3c2e-5a6b-4c8d-9e0f-1a2b3c4d5e6f';

describe('parseInsightQuery', () => {
  it('takes a question, a measure, up to two dimensions and filters on them', () => {
    expect(parseInsightQuery({ study: STUDY, question: 'verdict', measure: 'share' }).ok).toBe(true);
    expect(parseInsightQuery({ study: STUDY, question: 'verdict', measure: 'share', by: ['field:family', 'reviewer'], filters: { variant: ['model-a', null] } }).ok).toBe(true);
  });

  it('refuses a third dimension, one twice, an unknown dimension or measure, and anything else', () => {
    for (const bad of [
      { study: STUDY, question: 'verdict', measure: 'share', by: ['variant', 'import', 'reviewer'] },
      { study: STUDY, question: 'verdict', measure: 'share', by: ['variant', 'variant'] },
      { study: STUDY, question: 'verdict', measure: 'share', by: ['case'] },
      { study: STUDY, question: 'verdict', measure: 'median' },
      { study: STUDY, question: 'verdict', measure: 'share', filters: { variant: [{ x: 1 }] } },
      { study: 'nope', question: 'verdict', measure: 'share' },
      { study: STUDY, question: 'verdict', measure: 'share', colour: 'red' },
    ]) {
      expect(parseInsightQuery(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('segments', () => {
  it('are six bands of the answering person, each a dimension and a filter', () => {
    expect(SEGMENT_KEYS).toEqual(['age', 'gender', 'city', 'education', 'occupation', 'participant']);
    for (const key of SEGMENT_KEYS) {
      expect(parseInsightQuery({ study: STUDY, question: 'verdict', measure: 'share', by: [`segment:${key}`], filters: { [`segment:${key}`]: ['x'] } }).ok, key).toBe(true);
    }
    expect(parseInsightQuery({ study: STUDY, question: 'verdict', measure: 'share', by: ['segment:income'] }).ok).toBe(false);
    expect(parseInsightQuery({ study: STUDY, question: 'verdict', measure: 'share', by: ['segment:'] }).ok).toBe(false);
  });

  it('are told apart from other dimensions', () => {
    expect(segmentOf('segment:age')).toBe('age');
    expect(segmentOf('segment:income')).toBeNull();
    expect(segmentOf('field:segment:age')).toBeNull();
    expect(segmentOf('reviewer')).toBeNull();
  });
});

describe('agreementMetric', () => {
  it('compares a choice\'s answers as names and a score\'s as numbers, and nothing else', () => {
    const metric = (key: Parameters<typeof presetForm>[0]) => agreementMetric(presetForm(key, { locale: 'tr' }).questions[0] as never);
    expect([metric('binary'), metric('ab_tie'), metric('best_of_n'), metric('rating'), metric('slider'), metric('multi_ref')]).toEqual(['nominal', 'nominal', 'nominal', 'interval', 'interval', 'interval']);
    expect([metric('tags'), metric('comment'), metric('ranking'), metric('best_worst')]).toEqual([null, null, null, null]);
    expect(parseInsightQuery({ study: '7f3c2a10-0000-4000-8000-000000000001', question: 'quality', measure: 'agreement' }).ok).toBe(true);
    expect(parseInsightQuery({ study: '7f3c2a10-0000-4000-8000-000000000001', question: 'tags', measure: 'cooccurrence' }).ok).toBe(true);
  });
});

describe('measuresFor', () => {
  it('offers each question the measures that mean something for it', () => {
    expect(measuresFor(presetForm('binary', { locale: 'tr' }).questions[0] as never, 'single')).toEqual(['share', 'distribution', 'list']);
    expect(measuresFor(presetForm('ab_tie', { locale: 'tr' }).questions[0] as never, 'pair')).toEqual(['win_rate', 'share', 'list']);
    expect(measuresFor(presetForm('rating', { locale: 'tr' }).questions[0] as never, 'single')).toEqual(['mean', 'distribution', 'list']);
    expect(measuresFor(presetForm('slider', { locale: 'tr' }).questions[0] as never, 'single')).toEqual(['mean', 'distribution', 'list']);
    // A set's pick is a share per variant: there is no duel to win.
    expect(measuresFor(presetForm('best_of_n', { locale: 'tr' }).questions[0] as never, 'set')).toEqual(['share', 'list']);
    // A ranking is each variant's places, and its duels; a best-worst each variant's times best and worst.
    expect(measuresFor(presetForm('ranking', { locale: 'tr' }).questions[0] as never, 'set')).toEqual(['rank', 'win_rate', 'list']);
    expect(measuresFor(presetForm('best_worst', { locale: 'tr' }).questions[0] as never, 'set')).toEqual(['best_worst', 'list']);
    expect(measuresFor(presetForm('multi_ref', { locale: 'tr' }).questions[0] as never, 'set')).toEqual(['scores', 'list']);
    expect(measuresFor(presetForm('tags', { locale: 'tr' }).questions[0] as never, 'single')).toEqual(['frequency', 'list']);
    expect(measuresFor(presetForm('comment', { locale: 'tr' }).questions[0] as never, 'single')).toEqual(['list']);
  });
});
