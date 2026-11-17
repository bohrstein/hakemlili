/**
 * Filters over arbitrary fields: each field key takes several values, and "(none)" stands for an empty field.
 * The URL carries one parameter per field, values separated by commas (so a value cannot itself contain a comma).
 */
export const NONE = '(none)';

/** Selected values per field key. A key with no values is absent. */
export type FilterValues = Record<string, string[]>;

/** Reads the given field keys from search params; other parameters are ignored, values are trimmed and de-duplicated. */
export function parseFilters(params: URLSearchParams, keys: readonly string[]): FilterValues {
  const values: FilterValues = {};
  for (const key of keys) {
    const raw = params.get(key);
    if (!raw) continue;
    const list = raw.split(',').map((v) => v.trim()).filter(Boolean);
    if (list.length) values[key] = Array.from(new Set(list));
  }
  return values;
}

/** One parameter per field, in `keys` order when given, else in the order of the values. */
export function serializeFilters(values: FilterValues, keys: readonly string[] = Object.keys(values)): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of keys) {
    const list = values[key];
    if (list && list.length) params.set(key, list.join(','));
  }
  return params;
}

export function toggleValue(values: FilterValues, key: string, value: string): FilterValues {
  const current = values[key] ?? [];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  const out = { ...values };
  if (next.length) out[key] = next;
  else delete out[key];
  return out;
}

export function activeFilterCount(values: FilterValues): number {
  return Object.values(values).reduce((n, list) => n + (list?.length ?? 0), 0);
}

/**
 * Every filtered field must hold one of its wanted values. A list field matches when any of its elements is wanted.
 * An empty or missing field (or an empty list) matches "(none)".
 */
export function matchesFilters(fields: Record<string, unknown>, values: FilterValues): boolean {
  return Object.entries(values).every(([key, wanted]) => {
    if (!wanted || wanted.length === 0) return true;
    const own = fields[key];
    const held = (Array.isArray(own) ? own : [own]).filter((v) => v != null && v !== '').map(String);
    return held.length === 0 ? wanted.includes(NONE) : held.some((v) => wanted.includes(v));
  });
}
