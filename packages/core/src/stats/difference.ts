/**
 * How far one group is from another, with a 95% interval (docs/product/insights.md, "Phase 2": the breakdowns that
 * differ most). Pure, so the live page and anything frozen compute it the same way.
 */
import { Z95, wilson } from './interval';

export type Difference = { value: number; low: number; high: number };

/**
 * The difference of two independent proportions, `x1` of `n1` less `x2` of `n2`, with Newcombe's hybrid score interval
 * (his method 10, from the two Wilson intervals): it behaves near 0 and 1 where p1 - p2 ± z·se does not, and stays
 * inside -1 to 1 by construction (each Wilson interval stays inside 0 to 1). The counts may be fractional (a tie counted
 * as half a win). Null when either side has nothing to estimate from.
 */
export function shareDifference(x1: number, n1: number, x2: number, n2: number, z = Z95): Difference | null {
  const a = wilson(x1, n1, z);
  const b = wilson(x2, n2, z);
  if (!a || !b) return null;
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const value = p1 - p2;
  return {
    value,
    low: value - Math.sqrt((p1 - a.low) ** 2 + (b.high - p2) ** 2),
    high: value + Math.sqrt((a.high - p1) ** 2 + (p2 - b.low) ** 2),
  };
}

export type MeanSummary = { mean: number; sd: number | null; n: number };

/** The difference of two means, with Welch's normal interval. Null below two values a side, or without a spread. */
export function meanDifference(a: MeanSummary, b: MeanSummary, z = Z95): Difference | null {
  if (a.n < 2 || b.n < 2 || a.sd === null || b.sd === null) return null;
  const se = Math.sqrt((a.sd * a.sd) / a.n + (b.sd * b.sd) / b.n);
  if (!Number.isFinite(se)) return null;
  const value = a.mean - b.mean;
  return { value, low: value - z * se, high: value + z * se };
}

/** Whether a difference's interval leaves out 0: the groups differ beyond what chance would usually make. */
export const beyondChance = (difference: Difference) => difference.low > 0 || difference.high < 0;
