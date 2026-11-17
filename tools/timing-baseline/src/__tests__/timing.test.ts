import { describe, expect, it } from 'vitest';
import type { Decision } from '../exports';
import { analyse, gapsOf, quantile, summarize } from '../timing';

const T0 = Date.UTC(2026, 9, 1, 9);
/** One person's decisions at these seconds after T0. */
const at = (person: number, seconds: number[], over: Partial<Decision> = {}): Decision[] =>
  seconds.map((s, i) => ({ form: 'review', person, item: `p${person}-${i}`, at: T0 + s * 1000, work: 'verdict', clip: 'generated', ...over }));

describe('quantile', () => {
  it('interpolates between the two nearest values', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10, 20, 30, 40, 50], 0.25)).toBe(20);
    expect(quantile([7], 0.75)).toBe(7);
    expect(quantile([], 0.5)).toBeNaN();
  });
});

describe('gapsOf', () => {
  it('reads a task as the gap to the same person\'s previous decision', () => {
    const { gaps, sessions } = gapsOf([...at(1, [0, 10, 25]), ...at(2, [5, 8])], 300);
    expect(gaps.map((g) => [g.person, g.seconds]).sort()).toEqual([
      [1, 10],
      [1, 15],
      [2, 3],
    ]);
    expect(sessions).toBe(2);
  });

  it('leaves out a pause longer than the break and starts a new session after it', () => {
    const { gaps, sessions } = gapsOf(at(1, [0, 20, 20 + 301, 20 + 301 + 30]), 300);
    expect(gaps.map((g) => g.seconds)).toEqual([20, 30]);
    expect(sessions).toBe(2);
  });

  it('skips two saves in the same instant', () => {
    const same = [...at(1, [0, 10]), { ...at(1, [10])[0]!, item: 'other' }];
    expect(gapsOf(same, 300).gaps.map((g) => g.seconds)).toEqual([10]);
  });

  it('sorts each person\'s decisions by time, whatever the file order', () => {
    expect(gapsOf(at(1, [30, 0, 10]), 300).gaps.map((g) => g.seconds).sort((a, b) => a - b)).toEqual([10, 20]);
  });
});

describe('summarize', () => {
  it('gives the median of all gaps and the median of each reviewer\'s median', () => {
    // Reviewer 1 is fast and busy, reviewer 2 slow: the overall median leans to 1, the median of medians does not.
    const fast = at(1, Array.from({ length: 9 }, (_, i) => i * 5));
    const slow = at(2, [0, 40, 80, 120]);
    const { gaps, sessions } = gapsOf([...fast, ...slow], 300);
    expect(summarize(gaps, sessions)).toMatchObject({ gaps: 11, people: 2, sessions: 2, median: 5, medianOfPeople: 22.5 });
    expect(summarize([], 0)).toBeNull();
  });
});

describe('analyse', () => {
  it('reports one old screen at the main break, with the others beside it and the review screen split by work', () => {
    const decisions = [
      ...at(1, [0, 10, 20, 30], { work: 'verdict' }),
      ...at(1, [100, 140], { work: 'note', clip: 'failed' }).map((d, i) => ({ ...d, item: `n${i}` })),
      ...at(3, [0, 4], { form: 'pick', work: null, clip: null }),
    ];
    const review = analyse(decisions, 'review');
    expect(review).toMatchObject({ form: 'review', decisions: 6, from: '2026-10', to: '2026-10' });
    expect(review?.byBreak.map((b) => b.seconds)).toEqual([300, 120, 600]);
    expect(review?.byWork.find((w) => w.work === 'note')?.summary).toMatchObject({ gaps: 2, median: 55 });
    expect(review?.byClip.find((c) => c.clip === 'failed')?.summary?.gaps).toBe(2);
    expect(analyse(decisions, 'pick')).toMatchObject({ decisions: 2, main: { gaps: 1, median: 4 }, byWork: [], byClip: [] });
    expect(analyse([], 'pick')).toBeNull();
  });

  it('counts a decision read twice once', () => {
    const once = at(1, [0, 12, 30]);
    expect(analyse([...once, ...once], 'review')).toMatchObject({ decisions: 3, main: { gaps: 2 } });
  });

  it('reads a large export without overflowing the call stack', () => {
    const many = at(1, Array.from({ length: 200_000 }, (_, i) => i * 7));
    expect(analyse(many, 'review')?.main).toMatchObject({ gaps: 199_999, median: 7 });
  });
});
