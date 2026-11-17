/**
 * A dataset's variants across its studies (docs/product/insights.md, "Phase 2": a per-variant view across the studies of
 * one dataset). Studies on the same dataset join on variant: each study's first question is read per variant in its
 * own measure, and the dataset page lays the studies side by side. Nothing here is a new statistic: it picks, from the
 * rows the cards already draw, each variant's number.
 */
import type { Layout, Question } from '../forms/schema';
import { measuresFor, type InsightMeasure } from './query';
import type { InsightRow } from './rows';

/** How a study is asked for its variants: its card's measure, broken down by variant for single items. */
export type VariantAsk = { measure: InsightMeasure; byVariant: boolean };

export function variantAsk(question: Question, layout: Layout): VariantAsk | null {
  const [measure] = measuresFor(question, layout) as [InsightMeasure, ...InsightMeasure[]];
  if (measure === 'list') return null;
  // A single item's variant is a breakdown; a pair's and a set's variants are what they compare, in the whole.
  return { measure, byVariant: layout === 'single' };
}

export type VariantColumn = {
  /** The option or label a share is of (the most chosen in the study); none for every other measure. */
  key: string | null;
  values: Record<string, { value: number; n: number | null }>;
  /** A place is better the lower it is; everything else the higher. */
  better: 'higher' | 'lower';
};

/** Each variant's number in a study, from the rows of its `variantAsk`. */
export function variantColumn(ask: VariantAsk, rows: readonly InsightRow[]): VariantColumn {
  const better = ask.measure === 'rank' ? 'lower' : 'higher';
  if (!ask.byVariant) {
    const row = rows[0];
    const values: VariantColumn['values'] = {};
    if (row && typeof row.value !== 'number') for (const [variant, value] of Object.entries(row.value)) values[variant] = { value, n: row.counts?.[variant] ?? null };
    return { key: null, values, better };
  }
  const byVariant = rows.filter((row): row is InsightRow & { group: { variant: string } } => typeof row.group.variant === 'string');
  if (ask.measure === 'mean') {
    return { key: null, values: Object.fromEntries(byVariant.filter((row) => row.n > 0 && typeof row.value === 'number').map((row) => [row.group.variant, { value: row.value as number, n: row.n }])), better };
  }
  // A share or a frequency is of the option chosen most over the whole study.
  const totals = new Map<string, number>();
  for (const row of rows) if (typeof row.value !== 'number') for (const [key, share] of Object.entries(row.value)) totals.set(key, (totals.get(key) ?? 0) + share * row.n);
  const key = [...totals.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
  const values: VariantColumn['values'] = {};
  if (key !== null) for (const row of byVariant) if (row.n > 0 && typeof row.value !== 'number') values[row.group.variant] = { value: row.value[key] ?? 0, n: row.n };
  return { key, values, better };
}

/** The variant with the best number in a column, when one stands alone at the top. */
export function bestVariant(column: VariantColumn): string | null {
  const entries = Object.entries(column.values);
  if (entries.length < 2) return null;
  const sign = column.better === 'lower' ? -1 : 1;
  const sorted = entries.sort((a, b) => sign * (b[1].value - a[1].value));
  return sorted[0] && sorted[1] && sorted[0][1].value !== sorted[1][1].value ? sorted[0][0] : null;
}
