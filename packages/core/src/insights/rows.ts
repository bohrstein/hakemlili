/**
 * From the database's counts to the numbers the page shows (docs/product/insights.md): shares with Wilson intervals,
 * a mean with its interval, label frequencies, for a pair (and a ranking taken apart into its duels) the variants' win
 * rates, win matrix and Bradley-Terry ranking with a bootstrap interval, and for a set each variant's mean place or
 * best-worst score. Every row keeps its n.
 */
import { meanInterval, wilson, type Interval } from '../stats/interval';
import { krippendorffAlpha, type AgreementMetric, type Coincidence } from '../stats/agreement';
import { bestWorstScores, meanRanks, type ItemTallies } from '../stats/items';
import { bradleyTerryInterval, winMatrix, winRates, type PairOutcome, type RankedStrength } from '../stats/pairs';
import type { InsightMeasure, InsightScalar } from './query';

type Group = Record<string, InsightScalar>;

/** What `console_insight` sends, by measure. */
export type RawInsightRow =
  | { group: Group; n: number; counts: Record<string, number> }
  | { group: Group; n: number; mean: number | null; sd: number | null; median?: number | null }
  | { group: Group; n: number; pairs: { a: string; b: string; a_wins: number; b_wins: number; ties: number; both_bad: number }[] }
  /** Per variant, how often it was named where: a ranking's places, a best-worst's `best` and `worst`. */
  | { group: Group; n: number; items: ItemTallies }
  /**
   * A score per item: per variant its scores' n, mean, spread and median; with a hidden reference (`reference`), each
   * other variant's score less the reference's in the same answer, and how many answers gave the reference 90 or more.
   */
  | { group: Group; n: number; scores: Record<string, VariantScores>; reference: string | null; against: Record<string, ScoreGap>; reference_high: number | null }
  /** Agreement: the coincidence matrix of the tasks answered two times or more (`units`), over `n` pairable answers. */
  | { group: Group; n: number; units: number; coincidences: Coincidence[] }
  /** A multi's labels picked together: every two labels and the responses that picked both, out of `n`. */
  | { group: Group; n: number; together: { a: string; b: string; n: number }[] }
  | { group: Group; n: number; entries: InsightEntry[] };

export type VariantScores = { n: number; mean: number; sd: number | null; median: number };
export type ScoreGap = { n: number; mean: number; sd: number | null };

/** An item's first output, to show the item behind a number. */
/** An item's first output: a file (`key` in the connection `source`) or a text. */
export type InsightOutput = { modality: 'text' | 'image' | 'audio' | 'video'; key?: string; source?: string; text?: string; format?: 'plain' | 'markdown' | 'code' };

/**
 * One answer behind a number: the task, its items in slot order with their variants and first outputs, the answer, and
 * who gave it (internal studies).
 */
export type InsightEntry = {
  task: string;
  response: string;
  items: string[];
  variants: (string | null)[];
  outputs: (InsightOutput | null)[];
  value: unknown;
  reviewer: string | null;
};

export type InsightRow = {
  group: Group;
  /** The responses behind the row. */
  n: number;
  value: number | Record<string, number>;
  low?: number;
  high?: number;
  /** For a mean: the middle answer, when the database gave it. */
  median?: number;
  /** For a share, a frequency or a win rate: an interval per key. */
  intervals?: Record<string, Interval>;
  /** For a win rate: the variants by Bradley-Terry strength, with a bootstrap interval. */
  ranking?: RankedStrength[];
  /** For a win rate: row beats column. */
  matrix?: { variants: string[]; share: (number | null)[][] };
  /** For a ranking or a best-worst: the counts the value was made from, per variant. */
  tallies?: ItemTallies;
  /** For a score per item: each variant's median, and its n. */
  medians?: Record<string, number>;
  counts?: Record<string, number>;
  /** For a score per item with a hidden reference: which variant it is, each other variant's gap to it, and how many answers gave it 90 or more. */
  reference?: string;
  against?: Record<string, { n: number; value: number; low?: number; high?: number }>;
  referenceHigh?: number;
  /** For agreement: Krippendorff's alpha (null when it says nothing), over how many tasks. */
  agreement?: { alpha: number | null; units: number };
  /** For a multi's labels picked together: the pairs, the most frequent first. */
  together?: { a: string; b: string; n: number }[];
  /** For a list: the answers behind it. */
  entries?: InsightEntry[];
};

function shares(counts: Record<string, number>, n: number): Pick<InsightRow, 'value' | 'intervals'> {
  const value: Record<string, number> = {};
  const intervals: Record<string, Interval> = {};
  for (const [key, count] of Object.entries(counts)) {
    value[key] = n > 0 ? count / n : 0;
    const interval = wilson(count, n);
    if (interval) intervals[key] = interval;
  }
  return { value, intervals };
}

/**
 * The page's rows from the database's. `seed` fixes the bootstrap (the study and question make a good one), so the
 * same results draw the same intervals every time.
 */
export function insightRows(measure: InsightMeasure, raw: readonly RawInsightRow[], { seed = '', metric = 'nominal' }: { seed?: string; metric?: AgreementMetric } = {}): InsightRow[] {
  return raw.map((row): InsightRow => {
    const base = { group: row.group, n: row.n };
    if ('coincidences' in row) {
      const found = krippendorffAlpha(row.coincidences, metric);
      return { ...base, value: found?.alpha ?? 0, agreement: { alpha: found?.alpha ?? null, units: row.units } };
    }
    if ('together' in row) return { ...base, value: row.together.length, together: row.together };
    if ('counts' in row) {
      const { value, intervals } = shares(row.counts, row.n);
      // A distribution shows how answers spread; the intervals belong to a share or a frequency.
      return measure === 'distribution' ? { ...base, value } : { ...base, value, intervals };
    }
    if ('mean' in row) {
      if (row.mean === null) return { ...base, value: 0 };
      const interval = row.sd === null ? null : meanInterval(row.mean, row.sd, row.n);
      const median = typeof row.median === 'number' ? { median: row.median } : {};
      return { ...base, value: row.mean, ...(interval ? { low: interval.low, high: interval.high } : {}), ...median };
    }
    if ('pairs' in row) {
      const pairs: PairOutcome[] = row.pairs.map((p) => ({ a: p.a, b: p.b, aWins: p.a_wins, bWins: p.b_wins, ties: p.ties, bothBad: p.both_bad }));
      const rates = winRates(pairs);
      const { variants, share } = winMatrix(pairs);
      return {
        ...base,
        value: Object.fromEntries(rates.map((r) => [r.variant, r.rate])),
        intervals: Object.fromEntries(rates.map((r) => [r.variant, { low: r.low, high: r.high }])),
        ranking: bradleyTerryInterval(pairs, { seed: `${seed}:${JSON.stringify(row.group)}` }),
        matrix: { variants, share },
      };
    }
    if ('scores' in row) {
      const entries = Object.entries(row.scores);
      const interval = (mean: number, sd: number | null, n: number) => (sd === null ? null : meanInterval(mean, sd, n));
      const gaps = Object.entries(row.against).map(([variant, gap]) => {
        const around = interval(gap.mean, gap.sd, gap.n);
        return [variant, { n: gap.n, value: gap.mean, ...(around ? { low: around.low, high: around.high } : {}) }] as const;
      });
      return {
        ...base,
        value: Object.fromEntries(entries.map(([variant, s]) => [variant, s.mean])),
        intervals: Object.fromEntries(
          entries.flatMap(([variant, s]) => {
            const around = interval(s.mean, s.sd, s.n);
            // A mean of scores from 0 to 100 stays between them.
            return around ? [[variant, { low: Math.max(0, around.low), high: Math.min(100, around.high) }]] : [];
          }),
        ),
        medians: Object.fromEntries(entries.map(([variant, s]) => [variant, s.median])),
        counts: Object.fromEntries(entries.map(([variant, s]) => [variant, s.n])),
        ...(row.reference !== null ? { reference: row.reference, against: Object.fromEntries(gaps), referenceHigh: row.reference_high ?? 0 } : {}),
      };
    }
    if ('items' in row) {
      // A ranking's value is each variant's mean place (lower is better); a best-worst's its score (higher is better).
      const scored =
        measure === 'best_worst'
          ? bestWorstScores(row.items, row.n).map((s) => ({ variant: s.variant, value: s.score, low: s.low, high: s.high }))
          : meanRanks(row.items).map((r) => ({ variant: r.variant, value: r.mean, low: r.low, high: r.high }));
      return {
        ...base,
        value: Object.fromEntries(scored.map((s) => [s.variant, s.value])),
        intervals: Object.fromEntries(scored.flatMap((s) => (s.low !== undefined && s.high !== undefined ? [[s.variant, { low: s.low, high: s.high }]] : []))),
        tallies: row.items,
      };
    }
    return { ...base, value: row.entries.length, entries: row.entries };
  });
}
