/**
 * What a results card says about one question, as plain functions over core's rows (docs/product/insights.md, "The
 * page"): the headline figure, the split bar, a group against the whole, and when a number only points a direction. The
 * console's results page and the share server's frozen snapshot both draw from these, so they say the same thing.
 */
import { ITEM_SLOTS, type Question } from '../forms/schema';
import { bestWorstScores, meanRanks } from '../stats/items';
import type { InsightMeasure } from './query';
import type { InsightRow, RawInsightRow } from './rows';

/** Fewer responses than this behind a number: the page says it only points a direction (insights.md, "Honesty rules"). */
export const DIRECTIONAL_BELOW = 30;
export const directional = (n: number) => n < DIRECTIONAL_BELOW;

export type Headline = { key: string | null; value: number; low?: number; high?: number; n: number };

/**
 * A card's headline: the variant that wins most often (win rate), the most chosen option (share) or label (frequency),
 * the mean (mean), the variant with the best mean place (rank: the lowest) or the highest best-worst score, or the
 * number of answers (list).
 */
export function headline(measure: InsightMeasure, row: InsightRow | undefined): Headline | null {
  if (!row || row.n === 0) return null;
  if (typeof row.value === 'number') return { key: null, value: row.value, ...(row.low !== undefined && row.high !== undefined ? { low: row.low, high: row.high } : {}), n: row.n };
  // A place is better the lower it is; everything else the higher. The hidden reference is not a contender.
  const sign = measure === 'rank' ? -1 : 1;
  const top = Object.entries(row.value)
    .filter(([key]) => key !== row.reference)
    .sort((a, b) => sign * (b[1] - a[1]) || a[0].localeCompare(b[0]))[0];
  if (!top) return null;
  const interval = row.intervals?.[top[0]];
  return { key: top[0], value: top[1], ...(interval ? { low: interval.low, high: interval.high } : {}), n: row.n };
}

/**
 * Whether a question picks one of a set's items: a choice whose options are item slots, three or more of them (a pair's
 * two never are). Its results are counted by the variant picked, so their keys are variants, not the options.
 */
export function picksSetItems(question: { type: Question['type']; options?: readonly { key: string }[] }): boolean {
  const options = question.options ?? [];
  return question.type === 'choice' && options.length >= 3 && options.every((option) => (ITEM_SLOTS as readonly string[]).includes(option.key));
}

export type Segment = { key: string; share: number; look: 'ink' | 'grey' | 'outlined' };

/**
 * The split bar (docs/design/direction.md, "Console: results"): ink, grey, outlined. For two variants of a pair: the
 * first's wins, the draws, the second's wins. For a choice of up to three options: each option, in the form's order.
 * Anything else has no split bar.
 */
export function segments(measure: InsightMeasure, raw: RawInsightRow | undefined, question: Question): Segment[] {
  if (!raw || raw.n === 0) return [];
  if (measure === 'win_rate' && 'pairs' in raw && raw.pairs.length === 1) {
    const [pair] = raw.pairs;
    if (!pair) return [];
    return [
      { key: pair.a, share: pair.a_wins / raw.n, look: 'ink' },
      { key: 'draw', share: (pair.ties + pair.both_bad) / raw.n, look: 'grey' },
      { key: pair.b, share: pair.b_wins / raw.n, look: 'outlined' },
    ];
  }
  // A set's pick is counted by variant, not by option: there are no three options to split a bar into.
  if (measure === 'share' && 'counts' in raw && question.type === 'choice' && question.options.length <= 3 && !picksSetItems(question)) {
    const looks: Segment['look'][] = ['ink', 'grey', 'outlined'];
    return question.options.map((option, index) => ({ key: option.key, share: (raw.counts[option.key] ?? 0) / raw.n, look: looks[index] as Segment['look'] }));
  }
  return [];
}

/** A group's number for the headline's key, and how far it is from the whole (in points for a share, units for a mean). */
export function compare(row: InsightRow, key: string | null, overall: Headline | null): { value: number | null; difference: number | null } {
  const value = typeof row.value === 'number' ? row.value : key === null ? null : (row.value[key] ?? 0);
  if (row.n === 0 || value === null) return { value: null, difference: null };
  return { value, difference: overall ? value - overall.value : null };
}

/**
 * A slider's spread is counted in tens (the database does the counting, `console_insight`): ten bars, each named by its
 * first number, the last one holding 90 to 100.
 */
export const SLIDER_BINS: readonly { key: string; from: number; to: number }[] = Array.from({ length: 10 }, (_, index) => ({
  key: String(index * 10),
  from: index * 10,
  to: index === 9 ? 100 : index * 10 + 9,
}));

/** The bar a slider's answer is counted under. */
export function sliderBin(value: number): string {
  return String(Math.min(Math.floor(value / 10), 9) * 10);
}

/** The bars under a mean, in order: each value of a scale, the tens of a slider. Null for anything else. */
export function spreadKeys(question: { type: Question['type']; min?: number | null; max?: number | null }): string[] | null {
  if (question.type === 'slider') return SLIDER_BINS.map((bin) => bin.key);
  if (question.type !== 'scale' || typeof question.min !== 'number' || typeof question.max !== 'number') return null;
  return Array.from({ length: question.max - question.min + 1 }, (_, index) => String((question.min as number) + index));
}

/** What a bar under a mean is called: a scale's value as it is, a slider's tens as a range (`50–59`). */
export function spreadName(type: Question['type'], key: string): string {
  if (type !== 'slider') return key;
  const bin = SLIDER_BINS.find((entry) => entry.key === key);
  return bin ? `${bin.from}–${bin.to}` : key;
}

/** One variant of a ranking: its mean place with the interval, how often it was first, and its share of the duels it was in. */
export type RankLine = { variant: string; n: number; mean: number | null; low?: number; high?: number; first: number; duels: number | null };

/**
 * A ranking's table: every variant by its mean place, the best first. `duels` is the same question's win rate (a
 * ranking taken apart into every two variants). A variant of `variants` nobody ranked comes last, with no number.
 */
export function rankLines(row: InsightRow | undefined, duels: InsightRow | undefined, variants: readonly string[] = []): RankLine[] {
  const won = duels && typeof duels.value !== 'number' ? duels.value : {};
  const ranked = meanRanks(row?.tallies ?? {}).map((rank): RankLine => ({ ...rank, duels: won[rank.variant] ?? null }));
  const missing = variants.filter((variant) => !ranked.some((line) => line.variant === variant));
  return [...ranked, ...missing.map((variant): RankLine => ({ variant, n: 0, mean: null, first: 0, duels: null }))];
}

/** One variant of a best-worst: its score with the interval, and how often it was the best and the worst of the `n` times shown. */
export type EndsLine = { variant: string; n: number; score: number; low?: number; high?: number; best: number; worst: number };

/** A best-worst's table: every variant by its score, the highest first; one of `variants` never named either scores 0. */
export function endsLines(row: InsightRow | undefined, variants: readonly string[] = []): EndsLine[] {
  if (!row) return [];
  const tallies = { ...Object.fromEntries(variants.map((variant) => [variant, {}])), ...(row.tallies ?? {}) };
  return bestWorstScores(tallies, row.n);
}

/**
 * A measure whose value is a plain number (a mean, a mean place, a score), shown as it is; the others are shares, shown
 * as percentages and compared in points.
 */
export const isPlainMeasure = (measure: InsightMeasure) => measure === 'mean' || measure === 'rank' || measure === 'best_worst' || measure === 'scores';

/** One variant of a score per item: its mean with the interval, its median, and its gap to the hidden reference. */
export type ScoreLine = {
  variant: string;
  n: number;
  mean: number | null;
  low?: number;
  high?: number;
  median: number | null;
  /** This variant is the hidden reference. */
  reference: boolean;
  against: { value: number; low?: number; high?: number } | null;
};

/**
 * A score per item's table: every variant by its mean, the highest first, the hidden reference among them and marked; a
 * variant of `variants` nobody scored comes last, with no number.
 */
export function scoreLines(row: InsightRow | undefined, variants: readonly string[] = []): ScoreLine[] {
  const means = row && typeof row.value !== 'number' ? row.value : {};
  const scored = Object.entries(means)
    .sort((a, b) => b[1] - a[1] || compareKeys(a[0], b[0]))
    .map(([variant, mean]): ScoreLine => {
      const interval = row?.intervals?.[variant];
      const gap = row?.against?.[variant];
      return {
        variant,
        n: row?.counts?.[variant] ?? 0,
        mean,
        ...(interval ? { low: interval.low, high: interval.high } : {}),
        median: row?.medians?.[variant] ?? null,
        reference: row?.reference === variant,
        against: gap ? { value: gap.value, ...(gap.low !== undefined && gap.high !== undefined ? { low: gap.low, high: gap.high } : {}) } : null,
      };
    });
  const missing = variants.filter((variant) => !(variant in means));
  return [...scored, ...missing.map((variant): ScoreLine => ({ variant, n: 0, mean: null, median: null, reference: row?.reference === variant, against: null }))];
}

const compareKeys = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Fewer responses than this behind a number: it is not shown as a number at all, only as "not enough data". */
export const NOT_ENOUGH_BELOW = 5;
export const notEnough = (n: number) => n < NOT_ENOUGH_BELOW;

/**
 * Whether a pair's leader leads beyond chance (insights.md, "Phase 2": for A/B an explicit "difference is not
 * significant"): its win rate's interval leaves out a half. Null for anything but a win rate with an interval.
 */
export function significance(measure: InsightMeasure, top: Headline | null): 'significant' | 'not_significant' | null {
  if (measure !== 'win_rate' || !top || top.low === undefined || top.high === undefined) return null;
  return top.low <= 0.5 && top.high >= 0.5 ? 'not_significant' : 'significant';
}

/** A multi's labels picked together, the most frequent first, each with its share of all responses. */
export function togetherLines(row: InsightRow | undefined, limit = 5): { a: string; b: string; n: number; share: number }[] {
  if (!row?.together || row.n === 0) return [];
  return [...row.together]
    .sort((x, y) => y.n - x.n || compareKeys(x.a, y.a) || compareKeys(x.b, y.b))
    .slice(0, limit)
    .map((pair) => ({ ...pair, share: pair.n / row.n }));
}

