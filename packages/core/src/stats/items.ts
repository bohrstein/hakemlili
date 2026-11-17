/**
 * A set's items against each other, from how often each was named where (docs/product/insights.md, "rank" and
 * "best_worst"): a ranking's mean place per variant, and the best-worst score, (times best - times worst) / times
 * shown. The database counts (`console_insight`); the numbers and their intervals are made here.
 */
import { compareBytes } from '../slices/md5';
import { meanInterval } from './interval';

/** Per variant: how many times under each key. A ranking's keys are places (`1` the best); a best-worst's `best` and `worst`. */
export type ItemTallies = Record<string, Record<string, number>>;

export type MeanRank = { variant: string; n: number; mean: number; low?: number; high?: number; first: number };

/**
 * Each variant's mean place, 1 being the best, with a normal interval that stays inside the places there are; `first`
 * is how often it was put first. The best comes first; equal means keep byte order.
 */
export function meanRanks(tallies: ItemTallies): MeanRank[] {
  const places = Math.max(1, ...Object.values(tallies).flatMap((byPlace) => Object.keys(byPlace).map(Number).filter(Number.isFinite)));
  return Object.entries(tallies)
    .flatMap(([variant, byPlace]): MeanRank[] => {
      let n = 0;
      let sum = 0;
      let squares = 0;
      for (const [place, count] of Object.entries(byPlace)) {
        const at = Number(place);
        if (!Number.isFinite(at)) continue;
        n += count;
        sum += at * count;
        squares += at * at * count;
      }
      if (n === 0) return [];
      const mean = sum / n;
      const sd = n >= 2 ? Math.sqrt(Math.max(0, (squares - n * mean * mean) / (n - 1))) : 0;
      const interval = meanInterval(mean, sd, n);
      return [{ variant, n, mean, ...(interval ? { low: Math.max(1, interval.low), high: Math.min(places, interval.high) } : {}), first: byPlace['1'] ?? 0 }];
    })
    .sort((a, b) => a.mean - b.mean || compareBytes(a.variant, b.variant));
}

export type BestWorstScore = { variant: string; n: number; best: number; worst: number; score: number; low?: number; high?: number };

/**
 * Each variant's best-worst score over the `n` times it was shown: +1 when it was the best every time, -1 the worst
 * every time, 0 when as often one as the other (or never either). The interval is the normal one of a mean of +1, 0
 * and -1, kept inside -1 to 1. The highest score comes first.
 */
export function bestWorstScores(tallies: ItemTallies, n: number): BestWorstScore[] {
  return Object.entries(tallies)
    .map(([variant, counts]): BestWorstScore => {
      const best = counts.best ?? 0;
      const worst = counts.worst ?? 0;
      if (!(n > 0)) return { variant, n: 0, best, worst, score: 0 };
      const score = (best - worst) / n;
      const sd = n >= 2 ? Math.sqrt(Math.max(0, (best + worst - n * score * score) / (n - 1))) : 0;
      const interval = meanInterval(score, sd, n);
      return { variant, n, best, worst, score, ...(interval ? { low: Math.max(-1, interval.low), high: Math.min(1, interval.high) } : {}) };
    })
    .sort((a, b) => b.score - a.score || compareBytes(a.variant, b.variant));
}
