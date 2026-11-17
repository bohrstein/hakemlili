/**
 * Intervals for the numbers the results page shows (docs/product/insights.md, "Honesty rules": every number with its
 * n, and an interval where one applies). Pure, in core, so the page, exports and reports compute them the same way.
 */

export type Interval = { low: number; high: number };

/** The normal quantile for a 95% interval. */
export const Z95 = 1.959963984540054;

/**
 * Wilson's score interval for a proportion: `successes` of `n`. Unlike p ± z·se it stays inside 0 to 1 and behaves at
 * 0 and at n. Null when there is nothing to estimate from. `successes` may be fractional (a tie counted as half).
 */
export function wilson(successes: number, n: number, z = Z95): Interval | null {
  if (!(n > 0) || successes < 0 || successes > n) return null;
  const p = successes / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** A mean's interval by the normal approximation: mean ± z·sd/√n. Null below two values. */
export function meanInterval(mean: number, sd: number, n: number, z = Z95): Interval | null {
  if (!(n >= 2) || !Number.isFinite(mean) || !Number.isFinite(sd)) return null;
  const half = (z * sd) / Math.sqrt(n);
  return { low: mean - half, high: mean + half };
}
