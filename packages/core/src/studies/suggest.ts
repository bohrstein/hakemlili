/**
 * A form suggested from the data (docs/product/studies.md, "Spec"; implementation plan, P1A-07). The study editor asks
 * the database how the data looks and this decides what to start from; the person can always choose another form.
 *
 * - Two variants that share cases make a pair study: the two variants with the most items are compared (`compare`),
 *   with a tie and "both bad" (`ab_tie`), or against the reference when the items carry one (`ref_closer`).
 * - Otherwise a reference makes a rating against it (`ref_rating`), and anything else a plain rating (`rating`).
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
  /** Input roles seen on the dataset's items. */
  roles: readonly string[];
};

export type SuggestionReason = 'shared_cases' | 'reference' | 'plain';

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
  const pair = suggestedPair(profile.variants);
  const reference = profile.roles.includes(DEFAULT_REFERENCE_ROLE);
  if (pair && (profile.sharedCases ?? 0) > 0) {
    return { preset: reference ? 'ref_closer' : 'ab_tie', layout: 'pair', pairing: { compare: pair }, reason: 'shared_cases' };
  }
  if (reference) return { preset: 'ref_rating', layout: 'single', reason: 'reference' };
  return { preset: 'rating', layout: 'single', reason: 'plain' };
}
