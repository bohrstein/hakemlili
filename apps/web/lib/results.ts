/**
 * The results page as plain functions (docs/product/insights.md, "The page"): the view kept in the address, the answers
 * behind a bar, and the exports. What a card says (headline, split bar, comparison) is core's (`insights/summary.ts`),
 * shared with the frozen snapshot; the numbers come from core's `insightRows`. Nothing here computes a statistic.
 */
import { DIMENSION, ITEM_SLOTS, picksSetItems, sliderBin, wilson, type InsightDimension, type InsightEntry, type InsightMeasure, type InsightRow, type InsightScalar, type Layout, type Question } from '@hakemli/core';

export type ResultsView = { by: InsightDimension | null; filters: Partial<Record<InsightDimension, InsightScalar[]>> };

const isScalar = (value: unknown): value is InsightScalar => value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** The view from the address: `?by=field:family&filters={"variant":["model-a"]}`. Anything malformed is left out. */
export function readView(params: { get(name: string): string | null }): ResultsView {
  const by = params.get('by');
  let filters: ResultsView['filters'] = {};
  try {
    const parsed: unknown = JSON.parse(params.get('filters') ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      filters = Object.fromEntries(
        Object.entries(parsed).filter(([key, values]) => DIMENSION.test(key) && Array.isArray(values) && values.length > 0 && values.length <= 100 && values.every(isScalar)),
      ) as ResultsView['filters'];
    }
  } catch {
    filters = {};
  }
  return { by: by && DIMENSION.test(by) ? (by as InsightDimension) : null, filters };
}

/** The address of a view: the parameters it needs and no more, so a view is a short link. */
export function viewSearch(view: ResultsView): string {
  const params = new URLSearchParams();
  if (view.by) params.set('by', view.by);
  if (Object.keys(view.filters).length > 0) params.set('filters', JSON.stringify(view.filters));
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** The view with one group's values added as filters (a click on a breakdown row). */
export function narrowTo(view: ResultsView, group: Record<string, InsightScalar>): ResultsView {
  const filters = { ...view.filters };
  for (const [key, value] of Object.entries(group)) filters[key as InsightDimension] = [value];
  return { ...view, filters };
}

/**
 * Whether an answer is behind a bar (a click on a segment or a label's bar opens these): in a win rate the variant
 * whose item was chosen, or `draw` for a tie or "both bad"; otherwise the option, label or value it picked. A ranking's
 * row opens the answers that put its variant first; a best-worst's cell (`best:<variant>`, `worst:<variant>`) those
 * that named the variant so.
 */
export function answerIn(measure: InsightMeasure, key: string, entry: InsightEntry, type?: Question['type'], layout?: Layout): boolean {
  const { value } = entry;
  // A ranking and a best-worst name items by slot, the best first: the variant is the one in that slot.
  if (Array.isArray(value) && (type === 'rank' || type === 'best_worst')) {
    const variantAt = (index: number) => entry.variants[(ITEM_SLOTS as readonly string[]).indexOf(String(value[index]))];
    if (type === 'rank') return variantAt(0) === key;
    const cut = key.indexOf(':');
    return variantAt(key.slice(0, cut) === 'worst' ? 1 : 0) === key.slice(cut + 1);
  }
  // A set's pick names an item by its slot; its bar is the variant in that slot.
  if (layout === 'set' && type === 'choice' && measure === 'share' && typeof value === 'string' && (ITEM_SLOTS as readonly string[]).includes(value)) {
    return entry.variants[(ITEM_SLOTS as readonly string[]).indexOf(value)] === key;
  }
  // A slider's bar holds ten values (the last one eleven): an answer belongs to the bar it is counted under.
  if (type === 'slider' && measure === 'distribution') return typeof value === 'number' && sliderBin(value) === key;
  if (measure === 'win_rate') {
    if (key === 'draw') return value === 'tie' || value === 'both_bad';
    return (value === 'a' && entry.variants[0] === key) || (value === 'b' && entry.variants[1] === key);
  }
  if (Array.isArray(value)) return value.some((element) => String(element) === key);
  return value !== null && value !== undefined && String(value) === key;
}

/**
 * An answer as a person reads it: an option's label, a scale's value, a list of labels, a text. An answer that names a
 * set's items (a pick, a ranking, a best-worst) is read as their variants, given the task's `variants` in slot order:
 * a slot's letter means nothing to the reader, and the place it was shown at differs per reviewer.
 */
export function answerText(question: Question, value: unknown, variants?: readonly (string | null)[]): string {
  const variantOf = (slot: unknown) => variants?.[(ITEM_SLOTS as readonly string[]).indexOf(String(slot))] ?? String(slot);
  if (question.type === 'rank' && Array.isArray(value)) return value.map(variantOf).join(' › ');
  if (question.type === 'best_worst' && Array.isArray(value)) return `${question.bestLabel}: ${variantOf(value[0])} · ${question.worstLabel}: ${variantOf(value[1])}`;
  // A score per item: each item's score, in slot order, under its variant.
  if (question.type === 'multi_slider' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([slot, score]) => `${variantOf(slot)} ${String(score)}`)
      .join(' · ');
  }
  if (question.type === 'choice' && typeof value === 'string' && variants && picksSetItems(question)) return variantOf(value);
  if (question.type === 'choice' && typeof value === 'string') return question.options.find((option) => option.key === value)?.label ?? value;
  if (Array.isArray(value)) return value.map((entry) => (question.type === 'multi' ? (question.options.find((option) => option.key === entry)?.label ?? String(entry)) : String(entry))).join(', ');
  return value === null || value === undefined ? '' : String(value);
}

const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * A card's rows as CSV: one line per group, the group's dimensions first, then n, then each key's value (and its
 * interval, when it has one), or the mean with its interval. The lines are the rows on screen, so the totals agree.
 */
export function rowsToCsv(rows: readonly InsightRow[], dimensions: readonly string[]): string {
  const keys = [...new Set(rows.flatMap((row) => (typeof row.value === 'number' ? [] : Object.keys(row.value))))].sort();
  // A key a group never got still has an interval when its measure has them: core's, for 0 of n.
  const interval = (row: InsightRow, key: string) => row.intervals?.[key] ?? (row.intervals ? wilson(0, row.n) : null);
  const numeric = rows.some((row) => typeof row.value === 'number');
  const header = [...dimensions, 'n', ...(numeric ? ['value', 'low', 'high'] : keys.flatMap((key) => [key, `${key}_low`, `${key}_high`]))];
  const lines = rows.map((row) => [
    ...dimensions.map((dimension) => row.group[dimension] ?? null),
    row.n,
    ...(typeof row.value === 'number' ? [row.value, row.low ?? null, row.high ?? null] : keys.flatMap((key) => [(row.value as Record<string, number>)[key] ?? 0, interval(row, key)?.low ?? null, interval(row, key)?.high ?? null])),
  ]);
  return [header, ...lines].map((line) => line.map(csvCell).join(',')).join('\n') + '\n';
}

/**
 * The answers behind a list (a text question, or the drill-down) as CSV: one line per answer, its group first, then the
 * task, the items and their variants in slot order, the answer and the reviewer.
 */
export function entriesToCsv(rows: readonly InsightRow[], dimensions: readonly string[]): string {
  const header = [...dimensions, 'task', 'response', 'items', 'variants', 'value', 'reviewer'];
  const lines = rows.flatMap((row) =>
    (row.entries ?? []).map((entry) => [
      ...dimensions.map((dimension) => row.group[dimension] ?? null),
      entry.task,
      entry.response,
      entry.items.join(' '),
      entry.variants.map((variant) => variant ?? '').join(' '),
      entry.value,
      entry.reviewer,
    ]),
  );
  return [header, ...lines].map((line) => line.map(csvCell).join(',')).join('\n') + '\n';
}

/** A card's rows as JSON, with the question that asked for them. */
export function rowsToJson(query: { study: string; question: string; measure: InsightMeasure; by: InsightDimension | null; filters: ResultsView['filters'] }, rows: readonly InsightRow[]): string {
  return `${JSON.stringify({ query, rows }, null, 2)}\n`;
}
