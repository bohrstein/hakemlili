import { describe, expect, it } from 'vitest';
import { presetForm } from '../../forms/presets';
import { isShareableView, parseSnapshot, snapshotQuestion, type ResultsSnapshot } from '../snapshot';

const binary = presetForm('binary', { locale: 'tr' }).questions[0];
const rating = presetForm('rating', { locale: 'tr' }).questions[0];
const comment = presetForm('comment', { locale: 'tr' }).questions[0];

const snapshot = (overrides: Partial<ResultsSnapshot> = {}): ResultsSnapshot => ({
  version: 1,
  study: { id: '7f3c2a10-0000-4000-8000-000000000001', name: 'İyi mi', layout: 'single' },
  view: { by: 'field:family', filters: { variant: ['model-a'] } },
  dimensions: { 'field:family': 'Aile' },
  frozenAt: '2026-11-15T12:00:00.000Z',
  questions: [snapshotQuestion(binary as never, 'single', { overall: [{ group: {}, n: 4, counts: { good: 3, bad: 1 } }], breakdown: [{ group: { 'field:family': 'ugc' }, n: 2, counts: { good: 2 } }], spread: null })],
  ...overrides,
});

describe('snapshotQuestion', () => {
  it('keeps the question\'s words, the live card\'s measure and the counts', () => {
    const q = snapshotQuestion(binary as never, 'single', { overall: [{ group: {}, n: 4, counts: { good: 3, bad: 1 } }], breakdown: null, spread: null });
    expect(q).toMatchObject({ key: 'verdict', type: 'choice', measure: 'share', min: null, max: null, overall: { n: 4, counts: { good: 3, bad: 1 } }, breakdown: null });
    expect(q.options.map((option) => [option.key, option.tone])).toEqual([['good', 'good'], ['bad', 'bad']]);
    const r = snapshotQuestion(rating as never, 'single', { overall: [{ group: {}, n: 2, mean: 4, sd: 1 }], breakdown: null, spread: [{ group: {}, n: 2, counts: { '3': 1, '5': 1 } }] });
    expect(r).toMatchObject({ measure: 'mean', min: 1, max: 5, spread: { counts: { '3': 1, '5': 1 } } });
  });

  it('keeps a best-worst\'s two ends as the company named them, and a ranking\'s places with its duels', () => {
    const ends = presetForm('best_worst', { locale: 'en' }).questions[0];
    const b = snapshotQuestion(ends as never, 'set', { overall: [{ group: {}, n: 2, items: { m1: { best: 2 }, m2: { worst: 2 } } }], breakdown: null, spread: null });
    expect(b).toMatchObject({ type: 'best_worst', measure: 'best_worst', options: [{ key: 'best', label: 'Best' }, { key: 'worst', label: 'Worst' }] });
    const order = presetForm('ranking', { locale: 'en' }).questions[0];
    const duels = { group: {}, n: 2, pairs: [{ a: 'm1', b: 'm2', a_wins: 2, b_wins: 0, ties: 0, both_bad: 0 }] };
    const r = snapshotQuestion(order as never, 'set', { overall: [{ group: {}, n: 2, items: { m1: { '1': 2 }, m2: { '2': 2 } } }], breakdown: null, spread: [duels] });
    expect(r).toMatchObject({ type: 'rank', measure: 'rank', options: [], spread: duels });
    expect(parseSnapshot(JSON.parse(JSON.stringify(snapshot({ study: { id: '7f3c2a10-0000-4000-8000-000000000001', name: 'Sıra', layout: 'set' }, questions: [b, r] }))))?.questions).toEqual([b, r]);
  });

  it('keeps a score per item\'s counts with its hidden reference, and its range', () => {
    const scores = presetForm('multi_ref', { locale: 'tr' }).questions[0];
    const counts = { group: {}, n: 2, scores: { orig: { n: 2, mean: 100, sd: 0, median: 100 }, m1: { n: 2, mean: 50, sd: 10, median: 50 } }, reference: 'orig', against: { m1: { n: 2, mean: -50, sd: 10 } }, reference_high: 2 };
    const q = snapshotQuestion(scores as never, 'set', { overall: [counts], breakdown: null, spread: null });
    expect(q).toMatchObject({ type: 'multi_slider', measure: 'scores', min: 0, max: 100, options: [], overall: counts });
    expect(parseSnapshot(JSON.parse(JSON.stringify(snapshot({ study: { id: '7f3c2a10-0000-4000-8000-000000000001', name: 'Ses', layout: 'set' }, questions: [q] }))))?.questions).toEqual([q]);
  });

  it('keeps how much the reviewers agreed and the labels picked together, when they were asked for', () => {
    const agreement = { group: {}, n: 4, units: 2, coincidences: [{ a: 'good', b: 'good', weight: 4 }] };
    const together = { group: {}, n: 3, together: [{ a: 'blur', b: 'noise', n: 2 }] };
    const q = snapshotQuestion(binary as never, 'single', { overall: [{ group: {}, n: 4, counts: { good: 4 } }], breakdown: null, spread: null, agreement: [agreement], together: [together] });
    expect(q).toMatchObject({ agreement, together });
    expect(parseSnapshot(JSON.parse(JSON.stringify(snapshot({ questions: [q] }))))?.questions).toEqual([q]);
    // Asked for and nothing came back: kept as none. Not asked for: not there at all, as in snapshots frozen before.
    expect(snapshotQuestion(binary as never, 'single', { overall: [], breakdown: null, spread: null, agreement: [] }).agreement).toBeNull();
    expect('agreement' in snapshotQuestion(binary as never, 'single', { overall: [], breakdown: null, spread: null })).toBe(false);
    // A row of anything else is not kept there: it could hold an answer, or who gave it.
    const entry = { task: 't', response: 'r', items: [], variants: [], outputs: [], value: 'gizli', reviewer: 'ayse@example.com' };
    const leaked = snapshotQuestion(binary as never, 'single', { overall: [], breakdown: null, spread: null, agreement: [{ group: {}, n: 1, entries: [entry] }], together: [{ group: {}, n: 1, entries: [entry] }] });
    expect(leaked).toMatchObject({ agreement: null, together: null });
    expect(JSON.stringify(leaked)).not.toContain('ayse@example.com');
  });

  it('keeps how many answered a list, never what or who', () => {
    const entry = { task: 't', response: 'r', items: ['p-1'], variants: ['model-a'], outputs: [], value: 'gizli yorum', reviewer: 'ayse@example.com' };
    const q = snapshotQuestion(comment as never, 'single', { overall: [{ group: {}, n: 1, entries: [entry] }], breakdown: [{ group: { 'field:family': 'ugc' }, n: 1, entries: [entry] }], spread: null });
    expect(q.overall).toEqual({ group: {}, n: 1, entries: [] });
    expect(q.breakdown).toEqual([{ group: { 'field:family': 'ugc' }, n: 1, entries: [] }]);
    expect(JSON.stringify(q)).not.toContain('ayse@example.com');
    expect(JSON.stringify(q)).not.toContain('gizli');
    expect(snapshotQuestion(comment as never, 'single', { overall: [], breakdown: null, spread: null }).overall).toBeNull();
  });
});

describe('isShareableView', () => {
  it('refuses a view broken down or filtered by reviewer', () => {
    expect(isShareableView({ by: 'field:family', filters: { variant: ['model-a'] } })).toBe(true);
    expect(isShareableView({ by: 'reviewer', filters: {} })).toBe(false);
    expect(isShareableView({ by: null, filters: { reviewer: ['ayse@example.com'] } })).toBe(false);
  });

  it('lets a view by the people\'s bands leave: the database has already left out every group under five people', () => {
    expect(isShareableView({ by: 'segment:gender', filters: { 'segment:age': ['25-34'] } })).toBe(true);
  });
});

describe('parseSnapshot', () => {
  it('reads back what was frozen', () => {
    const frozen = snapshot();
    expect(parseSnapshot(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
  });

  it('refuses a document with answers, a reviewer dimension, another version or anything extra', () => {
    const base = snapshot();
    const withAnswers = { ...base, questions: [{ ...base.questions[0], overall: { group: {}, n: 1, entries: [{ value: 'x' }] } }] };
    expect(parseSnapshot(withAnswers)).toBeNull();
    expect(parseSnapshot({ ...base, view: { by: 'reviewer', filters: {} } })).toBeNull();
    expect(parseSnapshot({ ...base, view: { by: null, filters: { reviewer: ['a'] } } })).toBeNull();
    expect(parseSnapshot({ ...base, version: 2 })).toBeNull();
    expect(parseSnapshot({ ...base, extra: true })).toBeNull();
    expect(parseSnapshot({ ...base, frozenAt: 'yesterday' })).toBeNull();
    expect(parseSnapshot(null)).toBeNull();
  });
});
