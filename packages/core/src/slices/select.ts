/**
 * The reference selection of a slice: which items a definition picks, and in what order. The database does the same in
 * `private.slice_select` (0005_slices.sql); a test runs both over the same items and compares them id by id.
 *
 * - `ids` given: those items, nothing else, in id order.
 * - Otherwise every filter must match: `where` (all keys), `imports`, `variants`.
 * - Without `sample`: in id order. With it: ranked by `md5(seed:case)` (the item's id when it has no case), then by id,
 *   so items of one case stay together and every variant gives the same cases; the first `size`, or with `perVariant`
 *   the first `size` of each variant.
 *
 * Ids compare by their UTF-8 bytes, which is what `COLLATE "C"` does.
 */
import { compareBytes, md5Hex } from './md5';
import type { SliceDefinition, SliceScalar } from './schema';

/** An item as the selection reads it. */
export type SliceItem = { id: string; case: string | null; variant: string | null; importLabel: string | null; fields: Record<string, unknown> };

function same(a: unknown, b: SliceScalar): boolean {
  if (a === null || b === null) return a === b;
  return typeof a === typeof b && a === b;
}

/** Does one field of an item match the values asked for? */
export function fieldMatches(fields: Record<string, unknown>, key: string, wanted: SliceScalar | SliceScalar[]): boolean {
  const values = Array.isArray(wanted) ? wanted : [wanted];
  if (!Object.hasOwn(fields, key) || fields[key] === null) return values.includes(null);
  const value = fields[key];
  if (Array.isArray(value)) return value.some((element) => values.some((v) => same(element, v)));
  return values.some((v) => same(value, v));
}

export function matchesSlice(item: SliceItem, definition: SliceDefinition): boolean {
  if (definition.imports && !(item.importLabel !== null && definition.imports.includes(item.importLabel))) return false;
  if (definition.variants && !(item.variant !== null && definition.variants.includes(item.variant))) return false;
  for (const [key, wanted] of Object.entries(definition.where ?? {})) if (!fieldMatches(item.fields, key, wanted)) return false;
  return true;
}

/** The ids a definition selects, in the slice's order. */
export function selectSlice(items: readonly SliceItem[], definition: SliceDefinition): string[] {
  const byId = (a: SliceItem, b: SliceItem) => compareBytes(a.id, b.id);
  if (definition.ids) {
    const wanted = new Set(definition.ids);
    return items.filter((item) => wanted.has(item.id)).sort(byId).map((item) => item.id);
  }
  const matched = items.filter((item) => matchesSlice(item, definition));
  const { sample } = definition;
  if (!sample) return matched.sort(byId).map((item) => item.id);

  const ranked = matched
    .map((item) => ({ item, rank: md5Hex(`${sample.seed}:${item.case ?? item.id}`) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : byId(a.item, b.item)));
  if (!sample.perVariant) return ranked.slice(0, sample.size).map(({ item }) => item.id);
  const taken = new Map<string | null, number>();
  const out: string[] = [];
  for (const { item } of ranked) {
    const count = taken.get(item.variant) ?? 0;
    if (count >= sample.size) continue;
    taken.set(item.variant, count + 1);
    out.push(item.id);
  }
  return out;
}
