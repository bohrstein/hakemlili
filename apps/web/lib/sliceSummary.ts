/**
 * A slice definition at a glance: the filter, variant and import choices turned into short chips a reader can scan.
 * Used in the slices list on the dataset page so a reader does not have to open each slice to remember what it holds.
 */
import type { SliceDefinition, SliceScalar } from '@hakemli/core';

export type SliceSummaryEntry = { kind: 'where' | 'variants' | 'imports' | 'sample' | 'ids' | 'empty'; label: string; value: string };

const scalarText = (value: SliceScalar): string => {
  if (value === null) return '∅';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
};

const joinValues = (values: readonly SliceScalar[], max = 3): string => {
  const parts = values.slice(0, max).map(scalarText);
  if (values.length > max) parts.push(`+${values.length - max}`);
  return parts.join(', ');
};

/**
 * Lays a slice definition out as entries for a chip row. Field keys ("where") come first, then variants, imports and
 * sample. An explicit id list wins over everything (a slice built from ids ignores the other fields anyway). Empty
 * definition (open slice) returns one "empty" entry so the reader sees "all items" rather than a blank space.
 */
export function summarizeSlice(definition: SliceDefinition, labels: { where: string; variants: string; imports: string; sample: string; sampleItem: (opts: { size: number; seed: string; perVariant: boolean }) => string; ids: string; empty: string }): SliceSummaryEntry[] {
  if (definition.ids && definition.ids.length > 0) {
    return [{ kind: 'ids', label: labels.ids, value: String(definition.ids.length) }];
  }
  const entries: SliceSummaryEntry[] = [];
  if (definition.where) {
    for (const [key, raw] of Object.entries(definition.where)) {
      const values = Array.isArray(raw) ? raw : [raw];
      if (values.length === 0) continue;
      entries.push({ kind: 'where', label: key, value: joinValues(values) });
    }
  }
  if (definition.variants && definition.variants.length > 0) {
    entries.push({ kind: 'variants', label: labels.variants, value: joinValues(definition.variants) });
  }
  if (definition.imports && definition.imports.length > 0) {
    entries.push({ kind: 'imports', label: labels.imports, value: joinValues(definition.imports) });
  }
  if (definition.sample) {
    entries.push({
      kind: 'sample',
      label: labels.sample,
      value: labels.sampleItem({ size: definition.sample.size, seed: definition.sample.seed, perVariant: Boolean(definition.sample.perVariant) }),
    });
  }
  if (entries.length === 0) {
    return [{ kind: 'empty', label: labels.empty, value: '' }];
  }
  return entries;
}
