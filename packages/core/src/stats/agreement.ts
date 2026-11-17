/**
 * How much reviewers agree when they answer the same task (docs/product/insights.md, "Phase 2": inter-rater agreement):
 * Krippendorff's alpha, which takes any number of reviewers per task, tasks answered by only some of them, and a
 * nominal (choice) or interval (score) difference. 1 is full agreement, 0 what chance alone would give.
 *
 * The database counts the coincidence matrix (`console_insight`, measure `agreement`): within each task with two or
 * more answers, every ordered pair of different answers' values, each weighted 1 / (answers in the task - 1). That
 * matrix is all alpha needs; nothing else of the answers leaves the database for it.
 */

export type Coincidence = { a: string; b: string; weight: number };
export type AgreementMetric = 'nominal' | 'interval';
export type Agreement = { alpha: number; values: number };

/** A unit's values as the database counts them: every ordered pair of two different answers, 1 / (m - 1) each. */
export function coincidences(units: readonly (readonly (string | number)[])[]): Coincidence[] {
  const sums = new Map<string, Coincidence>();
  for (const unit of units) {
    if (unit.length < 2) continue;
    for (let i = 0; i < unit.length; i += 1)
      for (let j = 0; j < unit.length; j += 1) {
        if (i === j) continue;
        const a = String(unit[i]);
        const b = String(unit[j]);
        const at = `${a}\n${b}`;
        const entry = sums.get(at) ?? { a, b, weight: 0 };
        entry.weight += 1 / (unit.length - 1);
        sums.set(at, entry);
      }
  }
  return [...sums.values()];
}

const distance = (metric: AgreementMetric) =>
  metric === 'nominal' ? (a: string, b: string) => (a === b ? 0 : 1) : (a: string, b: string) => (Number(a) - Number(b)) ** 2;

/**
 * Krippendorff's alpha from the coincidence matrix: 1 - observed disagreement / expected disagreement. Null when there
 * is nothing to compare (fewer than two pairable values) or no variation at all (every answer the same: the expected
 * disagreement is 0, and alpha says nothing).
 */
export function krippendorffAlpha(matrix: readonly Coincidence[], metric: AgreementMetric): Agreement | null {
  const totals = new Map<string, number>();
  for (const { a, weight } of matrix) totals.set(a, (totals.get(a) ?? 0) + weight);
  const n = [...totals.values()].reduce((sum, value) => sum + value, 0);
  if (!(n >= 2)) return null;
  const d = distance(metric);
  const observed = matrix.reduce((sum, { a, b, weight }) => sum + weight * d(a, b), 0) / n;
  const values = [...totals.entries()];
  let expected = 0;
  for (const [a, na] of values) for (const [b, nb] of values) expected += na * nb * d(a, b);
  expected /= n * (n - 1);
  if (!(expected > 0)) return null;
  return { alpha: 1 - observed / expected, values: Math.round(n) };
}

/** Krippendorff's own reading: 0.8 or more can be relied on, from 0.667 tentative conclusions, below that not even those. */
export type AgreementLevel = 'high' | 'tentative' | 'low';
export const agreementLevel = (alpha: number): AgreementLevel => (alpha >= 0.8 ? 'high' : alpha >= 0.667 ? 'tentative' : 'low');

/** Tasks answered by two or more reviewers before a level is said: fewer say little either way. */
export const AGREEMENT_MIN_UNITS = 10;
