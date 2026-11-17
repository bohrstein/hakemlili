/**
 * Pair comparisons (docs/product/insights.md, "choice in a pair"): win rate per variant, the win matrix, and a
 * Bradley-Terry ranking with a bootstrap interval. A comparison is an answer to a choice between the items of a pair:
 * slot a's variant won, slot b's won, or neither (a tie, or both bad), which counts as half a win for each.
 */
import { fnv1a } from '../hash';
import { compareBytes } from '../slices/md5';
import { wilson } from './interval';

/** What one pair of variants did against each other: `a` was in slot a, `b` in slot b. */
export type PairOutcome = { a: string; b: string; aWins: number; bWins: number; ties: number; bothBad: number };

export type WinRate = { variant: string; n: number; wins: number; losses: number; ties: number; rate: number; low: number; high: number };

const draws = (pair: PairOutcome) => pair.ties + pair.bothBad;
const total = (pair: PairOutcome) => pair.aWins + pair.bWins + draws(pair);

/** The variants that appear, in byte order. */
export function variantsOf(pairs: readonly PairOutcome[]): string[] {
  return [...new Set(pairs.flatMap((pair) => (pair.a === pair.b ? [] : [pair.a, pair.b])))].sort(compareBytes);
}

/** Each variant's share of the points it could have won, a tie being half a point, with a Wilson interval. */
export function winRates(pairs: readonly PairOutcome[]): WinRate[] {
  return variantsOf(pairs).map((variant) => {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    for (const pair of pairs) {
      if (pair.a === pair.b) continue;
      if (pair.a === variant) {
        wins += pair.aWins;
        losses += pair.bWins;
        ties += draws(pair);
      } else if (pair.b === variant) {
        wins += pair.bWins;
        losses += pair.aWins;
        ties += draws(pair);
      }
    }
    const n = wins + losses + ties;
    const points = wins + ties / 2;
    const interval = wilson(points, n) ?? { low: 0, high: 1 };
    return { variant, n, wins, losses, ties, rate: n > 0 ? points / n : 0, low: interval.low, high: interval.high };
  });
}

/** Row beats column: the row variant's share of the points against the column variant; null where they never met. */
export function winMatrix(pairs: readonly PairOutcome[]): { variants: string[]; share: (number | null)[][]; n: number[][] } {
  const variants = variantsOf(pairs);
  const at = new Map(variants.map((variant, index) => [variant, index]));
  const points = variants.map(() => variants.map(() => 0));
  const n = variants.map(() => variants.map(() => 0));
  for (const pair of pairs) {
    const i = at.get(pair.a);
    const j = at.get(pair.b);
    if (i === undefined || j === undefined || i === j) continue;
    const games = total(pair);
    (n[i] as number[])[j] = ((n[i] as number[])[j] as number) + games;
    (n[j] as number[])[i] = ((n[j] as number[])[i] as number) + games;
    (points[i] as number[])[j] = ((points[i] as number[])[j] as number) + pair.aWins + draws(pair) / 2;
    (points[j] as number[])[i] = ((points[j] as number[])[i] as number) + pair.bWins + draws(pair) / 2;
  }
  const share = variants.map((_, i) => variants.map((__, j) => (i === j || (n[i] as number[])[j] === 0 ? null : ((points[i] as number[])[j] as number) / ((n[i] as number[])[j] as number))));
  return { variants, share, n };
}

export type Strength = { variant: string; strength: number };

/**
 * Bradley-Terry strengths by Hunter's MM algorithm: p_i = W_i / Σ_j n_ij / (p_i + p_j), with W_i the points a variant
 * won (a tie half to each). Strengths sum to 1, so p_i / (p_i + p_j) is the chance i beats j. A variant that never
 * won a point has strength 0. Converges for any data where every variant met another.
 */
export function bradleyTerry(pairs: readonly PairOutcome[], { iterations = 2000, tolerance = 1e-12 } = {}): Strength[] {
  const { variants, n } = winMatrix(pairs);
  const k = variants.length;
  if (k === 0) return [];
  const wins = variants.map((variant) => {
    const rate = winRates(pairs).find((r) => r.variant === variant);
    return rate ? rate.wins + rate.ties / 2 : 0;
  });
  let p = variants.map(() => 1 / k);
  for (let step = 0; step < iterations; step += 1) {
    const next = p.map((pi, i) => {
      let denominator = 0;
      for (let j = 0; j < k; j += 1) {
        const games = (n[i] as number[])[j] as number;
        if (j !== i && games > 0) denominator += games / (pi + (p[j] as number));
      }
      return denominator > 0 ? (wins[i] as number) / denominator : 0;
    });
    const sum = next.reduce((a, b) => a + b, 0);
    const normal = sum > 0 ? next.map((value) => value / sum) : next;
    const moved = normal.reduce((most, value, i) => Math.max(most, Math.abs(value - (p[i] as number))), 0);
    p = normal;
    if (moved < tolerance) break;
  }
  return variants.map((variant, i) => ({ variant, strength: p[i] as number }));
}

/** A small, seeded generator (mulberry32): the same seed gives the same bootstrap, so a report does not shift on reload. */
function generator(seed: string): () => number {
  let state = fnv1a(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type RankedStrength = Strength & { low: number; high: number };

/**
 * Bradley-Terry strengths with a percentile bootstrap interval: the comparisons are drawn again with replacement
 * `samples` times (seeded), the strengths computed each time, and the middle `level` of them kept.
 */
export function bradleyTerryInterval(pairs: readonly PairOutcome[], { samples = 200, seed = 'bradley-terry', level = 0.95 } = {}): RankedStrength[] {
  const point = bradleyTerry(pairs);
  if (point.length === 0) return [];
  type Game = { a: string; b: string; result: 'a' | 'b' | 'draw' };
  const games: Game[] = pairs.flatMap((pair) =>
    pair.a === pair.b
      ? []
      : [
          ...Array.from({ length: pair.aWins }, () => ({ a: pair.a, b: pair.b, result: 'a' as const })),
          ...Array.from({ length: pair.bWins }, () => ({ a: pair.a, b: pair.b, result: 'b' as const })),
          ...Array.from({ length: draws(pair) }, () => ({ a: pair.a, b: pair.b, result: 'draw' as const })),
        ],
  );
  const random = generator(seed);
  const draws_ = new Map(point.map((s) => [s.variant, [] as number[]]));
  for (let sample = 0; sample < samples; sample += 1) {
    const tally = new Map<string, PairOutcome>();
    for (let drawn = 0; drawn < games.length; drawn += 1) {
      const game = games[Math.floor(random() * games.length)] as Game;
      const id = `${game.a}\n${game.b}`;
      const outcome = tally.get(id) ?? { a: game.a, b: game.b, aWins: 0, bWins: 0, ties: 0, bothBad: 0 };
      if (game.result === 'a') outcome.aWins += 1;
      else if (game.result === 'b') outcome.bWins += 1;
      else outcome.ties += 1;
      tally.set(id, outcome);
    }
    const strengths = new Map(bradleyTerry([...tally.values()]).map((s) => [s.variant, s.strength]));
    // A variant left out of a resample had no comparison in it: it counts as no information, not as strength 0.
    for (const [variant, list] of draws_) if (strengths.has(variant)) list.push(strengths.get(variant) as number);
  }
  return point.map((s) => {
    const sorted = [...(draws_.get(s.variant) ?? [])].sort((x, y) => x - y);
    if (sorted.length === 0) return { ...s, low: s.strength, high: s.strength };
    const low = sorted[Math.max(0, Math.floor(((1 - level) / 2) * sorted.length))] as number;
    const high = sorted[Math.min(sorted.length - 1, Math.ceil(((1 + level) / 2) * sorted.length) - 1)] as number;
    return { ...s, low, high };
  });
}
