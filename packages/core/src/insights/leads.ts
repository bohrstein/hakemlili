/**
 * The breakdowns that differ most (docs/product/insights.md, "Phase 2"): every group of every dimension set against the
 * rest of the answers, and the ones whose difference leaves chance behind, the largest first. Only with enough answers
 * on both sides; and a lead is a place to look, not a conclusion ("Honesty rules").
 *
 * The rest of a group is the whole less the group, count by count, so it needs nothing the database does not already
 * send: an answer in two groups of a list field is in the whole once and in each group once.
 */
import { beyondChance, meanDifference, shareDifference, type Difference } from '../stats/difference';
import type { InsightMeasure, InsightScalar } from './query';
import type { RawInsightRow } from './rows';

/** Answers a group needs, and its rest, before it can be a lead: the line under which a number only points a direction. */
export const LEAD_MIN = 30;

/** The measures a lead is read in: a share (a choice, a set's pick), a label's frequency, a mean, a win rate. */
export const LEAD_MEASURES: readonly InsightMeasure[] = ['share', 'frequency', 'mean', 'win_rate'];

export type Lead = {
  dimension: string;
  group: InsightScalar;
  /** Answers in the group, and in the rest. */
  n: number;
  restN: number;
  /** The group's number and the rest's: a share or a win rate from 0 to 1, a mean in its own units. */
  value: number;
  rest: number;
  difference: Difference;
};

type Side = { value: number; difference: (other: Side) => Difference | null; n: number };

/** A variant's points in a win rate: its wins and half its draws, out of the comparisons it was in. */
function points(row: Extract<RawInsightRow, { pairs: unknown }>, variant: string): { x: number; n: number } {
  let x = 0;
  let n = 0;
  for (const pair of row.pairs) {
    const draws = pair.ties + pair.both_bad;
    if (pair.a === variant) {
      x += pair.a_wins + draws / 2;
      n += pair.a_wins + pair.b_wins + draws;
    } else if (pair.b === variant) {
      x += pair.b_wins + draws / 2;
      n += pair.a_wins + pair.b_wins + draws;
    }
  }
  return { x, n };
}

/** A group and its rest as two numbers that can be compared, or null when the measure or the rows do not allow it. */
function sides(measure: InsightMeasure, key: string | null, whole: RawInsightRow, group: RawInsightRow): { group: Side; rest: Side } | null {
  const share = (x: number, n: number): Side => ({ value: n > 0 ? x / n : 0, n, difference: (other) => shareDifference(x, n, other.value * other.n, other.n) });
  if ((measure === 'share' || measure === 'frequency') && 'counts' in whole && 'counts' in group && key !== null) {
    const x = group.counts[key] ?? 0;
    return { group: share(x, group.n), rest: share((whole.counts[key] ?? 0) - x, whole.n - group.n) };
  }
  if (measure === 'win_rate' && 'pairs' in whole && 'pairs' in group && key !== null) {
    const inGroup = points(group, key);
    const all = points(whole, key);
    return { group: share(inGroup.x, inGroup.n), rest: share(all.x - inGroup.x, all.n - inGroup.n) };
  }
  if (measure === 'mean' && 'mean' in whole && 'mean' in group && whole.mean !== null && group.mean !== null) {
    // Sums and sums of squares subtract; a mean and a spread do not.
    const sums = (mean: number, sd: number | null, n: number) => ({ sum: mean * n, squares: (sd ?? 0) ** 2 * Math.max(n - 1, 0) + n * mean * mean });
    const a = sums(group.mean, group.sd, group.n);
    const all = sums(whole.mean, whole.sd, whole.n);
    const restN = whole.n - group.n;
    const restMean = restN > 0 ? (all.sum - a.sum) / restN : 0;
    const restVariance = restN > 1 ? (all.squares - a.squares - restN * restMean * restMean) / (restN - 1) : null;
    const mine = { mean: group.mean, sd: group.sd, n: group.n };
    const theirs = { mean: restMean, sd: restVariance === null ? null : Math.sqrt(Math.max(0, restVariance)), n: restN };
    return {
      group: { value: group.mean, n: group.n, difference: () => meanDifference(mine, theirs) },
      rest: { value: restMean, n: restN, difference: () => meanDifference(theirs, mine) },
    };
  }
  return null;
}

/**
 * The leads of a question: for each dimension's groups, the group against its rest in the card's measure (`key` is the
 * headline's option, label or variant; none for a mean). Kept when both sides have `min` answers and the difference's
 * interval leaves out 0; the largest differences first, at most `limit`.
 */
export function leads(
  measure: InsightMeasure,
  key: string | null,
  whole: RawInsightRow | undefined,
  breakdowns: readonly { dimension: string; rows: readonly RawInsightRow[] }[],
  { min = LEAD_MIN, limit = 3 }: { min?: number; limit?: number } = {},
): Lead[] {
  if (!whole || !LEAD_MEASURES.includes(measure)) return [];
  const found: Lead[] = [];
  for (const { dimension, rows } of breakdowns) {
    for (const row of rows) {
      const pair = sides(measure, key, whole, row);
      if (!pair || pair.group.n < min || pair.rest.n < min) continue;
      const difference = pair.group.difference(pair.rest);
      if (!difference || !beyondChance(difference)) continue;
      found.push({ dimension, group: row.group[dimension] ?? null, n: pair.group.n, restN: pair.rest.n, value: pair.group.value, rest: pair.rest.value, difference });
    }
  }
  return found.sort((a, b) => Math.abs(b.difference.value) - Math.abs(a.difference.value) || a.dimension.localeCompare(b.dimension)).slice(0, limit);
}
