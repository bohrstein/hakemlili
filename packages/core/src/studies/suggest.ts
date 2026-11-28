/**
 * A form suggested from the data (docs/product/studies.md, "Spec"; implementation plan, P1A-07; D-050). The study
 * editor asks the database how the data looks and this decides what to start from; the person can always choose
 * another form. Only presets the editor offers are suggested (`OFFERED_PRESETS`).
 *
 * - Three or more variants that share cases make a set study: the three with the most items are ranked (`ranking`).
 * - Two variants that share cases make a pair study: the two with the most items are compared, with a tie and "both
 *   bad" (`ab_tie`), or against the reference when the items carry one (`ref_closer`).
 * - Anything else is rated one output at a time (`rating`).
 */
import { DEFAULT_REFERENCE_ROLE } from '../forms/presets';
import { SET_SIZES, type Layout, type PresetKey } from '../forms/schema';
import { compareBytes } from '../slices/md5';
import type { Pairing } from './spec';

export type VariantCount = { variant: string; items: number };

/** What the editor learned about a dataset. */
export type DataProfile = {
  variants: readonly VariantCount[];
  /** Cases the two variants of `suggestedPair` share; null when there was no pair to ask about. */
  sharedCases: number | null;
  /** Cases every variant of `suggestedSet(variants, SET_SIZES.min)` has; null or absent when there was no set to ask about. */
  setCases?: number | null;
  /** Input roles seen on the dataset's items. */
  roles: readonly string[];
};

export type SuggestionReason = 'shared_set' | 'shared_cases' | 'plain';

export type FormSuggestion = { preset: PresetKey; layout: Layout; pairing?: Pairing; reason: SuggestionReason };

/** The two variants a pair study would compare: the most items first, ties in byte order. Null below two variants. */
export function suggestedPair(variants: readonly VariantCount[]): [string, string] | null {
  const ranked = [...variants].sort((a, b) => b.items - a.items || compareBytes(a.variant, b.variant));
  const [first, second] = ranked;
  return first && second ? [first.variant, second.variant] : null;
}

/**
 * The variants a set study would show when nobody has named them: the `size` with the most items, ties in byte order.
 * Null when the dataset has fewer than a set's three.
 */
export function suggestedSet(variants: readonly VariantCount[], size: number): string[] | null {
  const ranked = [...variants].sort((a, b) => b.items - a.items || compareBytes(a.variant, b.variant)).map((entry) => entry.variant);
  return ranked.length >= SET_SIZES.min ? ranked.slice(0, Math.min(Math.max(size, SET_SIZES.min), SET_SIZES.max)) : null;
}

export function suggestForm(profile: DataProfile): FormSuggestion {
  const set = suggestedSet(profile.variants, SET_SIZES.min);
  if (set && (profile.setCases ?? 0) > 0) return { preset: 'ranking', layout: 'set', pairing: { compare: set }, reason: 'shared_set' };
  const pair = suggestedPair(profile.variants);
  if (pair && (profile.sharedCases ?? 0) > 0) {
    const reference = profile.roles.includes(DEFAULT_REFERENCE_ROLE);
    return { preset: reference ? 'ref_closer' : 'ab_tie', layout: 'pair', pairing: { compare: pair }, reason: 'shared_cases' };
  }
  return { preset: 'rating', layout: 'single', reason: 'plain' };
}
