/**
 * A frozen results view (docs/product/insights.md, "Frozen snapshot"): the counts the database gave for every question
 * at one moment, with what is needed to draw them again: the questions' words, the view and its dimensions' names. The
 * share server draws it with the same rows and summary functions as the live page, and the bootstrap is seeded by the
 * study and the question, so the frozen page shows what the live one showed at that moment, and nothing later changes it.
 *
 * Who answered never leaves the company: a snapshot is not broken down or filtered by reviewer, and keeps no answer of a
 * list (texts, the items behind a number), only how many there were.
 */
import { z } from 'zod';
import type { Layout, Question } from '../forms/schema';
import { INSIGHT_MEASURES, measuresFor, type InsightDimension, type InsightMeasure, type InsightScalar } from './query';
import type { RawInsightRow } from './rows';

export const SNAPSHOT_VERSION = 1;

export type SnapshotQuestion = {
  key: string;
  label: string;
  type: Question['type'];
  options: { key: string; label: string; tone?: 'good' | 'bad' | 'neutral' }[];
  min: number | null;
  max: number | null;
  measure: InsightMeasure;
  /** The whole, under the view's filters; null when nobody answered. */
  overall: RawInsightRow | null;
  /** One row per group of the view's breakdown; null without a breakdown. */
  breakdown: RawInsightRow[] | null;
  /** The card's second count: a scale's or a slider's spread under its mean, a ranking's duels between its variants. */
  spread: RawInsightRow | null;
  /** How much the reviewers agreed (the coincidence matrix, never who said what), when the question has a measure of it. */
  agreement?: RawInsightRow | null;
  /** A multi's labels picked together. */
  together?: RawInsightRow | null;
};

export type ResultsSnapshot = {
  version: typeof SNAPSHOT_VERSION;
  study: { id: string; name: string; layout: Layout };
  view: { by: InsightDimension | null; filters: Partial<Record<InsightDimension, InsightScalar[]>> };
  /** The names of the view's dimensions as the console showed them (a field's label). */
  dimensions: Record<string, string>;
  frozenAt: string;
  questions: SnapshotQuestion[];
};

/** A view that may leave the company: no reviewer in its breakdown or its filters. */
export function isShareableView(view: { by: InsightDimension | null; filters: Partial<Record<InsightDimension, InsightScalar[]>> }): boolean {
  return view.by !== 'reviewer' && !Object.keys(view.filters).includes('reviewer');
}

/** A list's rows without their answers: how many, never what or by whom. */
const withoutAnswers = (row: RawInsightRow): RawInsightRow => ('entries' in row ? { group: row.group, n: row.n, entries: [] } : row);

/** One question frozen: its words, the measure the live card uses, and the rows the database gave for it. */
export function snapshotQuestion(
  question: Question,
  layout: Layout,
  rows: { overall: RawInsightRow[]; breakdown: RawInsightRow[] | null; spread: RawInsightRow[] | null; agreement?: RawInsightRow[] | null; together?: RawInsightRow[] | null },
): SnapshotQuestion {
  const [measure] = measuresFor(question, layout) as [InsightMeasure, ...InsightMeasure[]];
  const choices = question.type === 'choice' || question.type === 'multi';
  return {
    key: question.key,
    label: question.label,
    type: question.type,
    options: choices
      ? question.options.map((option) => ({ key: option.key, label: option.label, ...(option.tone ? { tone: option.tone } : {}) }))
      : question.type === 'best_worst'
        ? // A best-worst's two ends, as the company named them: what its counts are called.
          [
            { key: 'best', label: question.bestLabel },
            { key: 'worst', label: question.worstLabel },
          ]
        : [],
    min: question.type === 'scale' || question.type === 'slider' || question.type === 'multi_slider' ? question.min : null,
    max: question.type === 'scale' || question.type === 'slider' || question.type === 'multi_slider' ? question.max : null,
    measure,
    overall: rows.overall[0] ? withoutAnswers(rows.overall[0]) : null,
    breakdown: rows.breakdown ? rows.breakdown.map(withoutAnswers) : null,
    spread: rows.spread?.[0] ?? null,
    // Only the counts these measures send are kept: never a row that could hold an answer or who gave it.
    ...(rows.agreement !== undefined ? { agreement: rows.agreement?.find((row) => 'coincidences' in row) ?? null } : {}),
    ...(rows.together !== undefined ? { together: rows.together?.find((row) => 'together' in row) ?? null } : {}),
  };
}

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const group = z.record(scalar);
const count = z.number().int().min(0);
const rawRow = z.union([
  z.object({ group, n: count, counts: z.record(count) }).strict(),
  z.object({ group, n: count, mean: z.number().nullable(), sd: z.number().nullable(), median: z.number().nullable().optional() }).strict(),
  z.object({ group, n: count, pairs: z.array(z.object({ a: z.string(), b: z.string(), a_wins: count, b_wins: count, ties: count, both_bad: count }).strict()) }).strict(),
  z.object({ group, n: count, items: z.record(z.record(count)) }).strict(),
  z
    .object({
      group,
      n: count,
      scores: z.record(z.object({ n: count, mean: z.number(), sd: z.number().nullable(), median: z.number() }).strict()),
      reference: z.string().max(200).nullable(),
      against: z.record(z.object({ n: count, mean: z.number(), sd: z.number().nullable() }).strict()),
      reference_high: count.nullable(),
    })
    .strict(),
  z.object({ group, n: count, units: count, coincidences: z.array(z.object({ a: z.string().max(200), b: z.string().max(200), weight: z.number().min(0) }).strict()).max(20_000) }).strict(),
  z.object({ group, n: count, together: z.array(z.object({ a: z.string().max(200), b: z.string().max(200), n: count }).strict()).max(200) }).strict(),
  z.object({ group, n: count, entries: z.array(z.never()).max(0) }).strict(),
]);
const dimension = z.string().regex(/^(field:[A-Za-z_][A-Za-z0-9_.-]{0,63}|variant|import)$/);

const schema = z
  .object({
    version: z.literal(SNAPSHOT_VERSION),
    study: z.object({ id: z.string().uuid(), name: z.string().min(1).max(200), layout: z.enum(['single', 'pair', 'set']) }).strict(),
    view: z.object({ by: dimension.nullable(), filters: z.record(dimension, z.array(scalar).max(100)) }).strict(),
    dimensions: z.record(z.string().max(200)),
    frozenAt: z.string().datetime({ offset: true }),
    questions: z
      .array(
        z
          .object({
            key: z.string().regex(/^[a-z][a-z0-9_]*$/).max(40),
            label: z.string().max(500),
            type: z.enum(['choice', 'multi', 'scale', 'text', 'slider', 'rank', 'best_worst', 'multi_slider']),
            options: z.array(z.object({ key: z.string().max(40), label: z.string().max(200), tone: z.enum(['good', 'bad', 'neutral']).optional() }).strict()).max(50),
            min: z.number().int().nullable(),
            max: z.number().int().nullable(),
            measure: z.enum(INSIGHT_MEASURES),
            overall: rawRow.nullable(),
            breakdown: z.array(rawRow).max(1000).nullable(),
            spread: rawRow.nullable(),
            agreement: rawRow.nullable().optional(),
            together: rawRow.nullable().optional(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict();

/** A snapshot read back, or null for anything else: the share server draws only what this accepts. */
export function parseSnapshot(input: unknown): ResultsSnapshot | null {
  const parsed = schema.safeParse(input);
  return parsed.success ? (parsed.data as ResultsSnapshot) : null;
}
