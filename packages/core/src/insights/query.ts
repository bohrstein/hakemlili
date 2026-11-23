/**
 * The insight query (docs/product/insights.md, "Query contract"): one question of a study, one measure, broken down by
 * up to two dimensions and narrowed by filters. The database answers it (`console_insight`) with counts; `insightRows`
 * turns those into the numbers the page shows, intervals included, so the statistics live in one place.
 */
import { z } from 'zod';
import type { Layout, Question } from '../forms/schema';
import type { AgreementMetric } from '../stats/agreement';

export const INSIGHT_MEASURES = ['share', 'mean', 'distribution', 'win_rate', 'frequency', 'rank', 'best_worst', 'scores', 'agreement', 'cooccurrence', 'list'] as const;
export type InsightMeasure = (typeof INSIGHT_MEASURES)[number];

/**
 * A field of the item (slot a's in a pair), its variant, the label of the import that last wrote it, the reviewer (an
 * internal study's only), or a band of the answering person (D-046): shown only in groups of five people or more.
 */
export const SEGMENT_KEYS = ['age', 'gender', 'city', 'education', 'occupation', 'participant'] as const;
export type SegmentKey = (typeof SEGMENT_KEYS)[number];
export type InsightDimension = `field:${string}` | 'variant' | 'import' | 'reviewer' | `segment:${SegmentKey}`;
export const segmentOf = (dimension: string): SegmentKey | null =>
  dimension.startsWith('segment:') && (SEGMENT_KEYS as readonly string[]).includes(dimension.slice(8)) ? (dimension.slice(8) as SegmentKey) : null;
/** The fewest people a segment's group is shown for (docs/architecture/security.md); the database applies it. */
export const MIN_SEGMENT_PEOPLE = 5;
export type InsightScalar = string | number | boolean | null;

export type InsightQuery = {
  study: string;
  question: string;
  measure: InsightMeasure;
  by?: InsightDimension[];
  filters?: Partial<Record<InsightDimension, InsightScalar[]>>;
};

export const DIMENSION = /^(field:[A-Za-z_][A-Za-z0-9_.-]{0,63}|variant|import|reviewer|segment:(age|gender|city|education|occupation|participant))$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const dimension = z.string().regex(DIMENSION);
const schema = z
  .object({
    study: z.string().regex(UUID),
    question: z.string().regex(/^[a-z][a-z0-9_]*$/).max(40),
    measure: z.enum(INSIGHT_MEASURES),
    by: z
      .array(dimension)
      .max(2)
      .refine((dims) => new Set(dims).size === dims.length)
      .optional(),
    filters: z.record(dimension, z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(100)).optional(),
  })
  .strict();

/** Checks a query's shape. Whether its measure suits its question is the database's to say, against the study's form. */
export function parseInsightQuery(input: unknown): { ok: true; query: InsightQuery } | { ok: false } {
  const parsed = schema.safeParse(input);
  return parsed.success ? { ok: true, query: parsed.data as InsightQuery } : { ok: false };
}

/**
 * The measures a question answers: a choice its share and distribution (in a pair, when it picks between the items, the
 * variants' win rate; in a set, the share of each variant picked), a scale and a slider their mean and distribution (a
 * slider's in tens), a multi its label frequency, a ranking each variant's places (`rank`) and the wins of every two
 * variants against each other (`win_rate`), a best-worst each variant's times best and worst, a score per item each
 * variant's scores (against the hidden reference, when the study names one); any question its list.
 */
export function measuresFor(question: Question, layout: Layout): InsightMeasure[] {
  switch (question.type) {
    case 'choice': {
      const picksItems = layout !== 'single' && question.options.some((option) => option.key === 'a');
      // A set's pick is counted by the variant picked (`console_insight`): a share per variant, no duel to win.
      if (picksItems && layout === 'set') return ['share', 'list'];
      return picksItems ? ['win_rate', 'share', 'list'] : ['share', 'distribution', 'list'];
    }
    case 'scale':
    case 'slider':
      return ['mean', 'distribution', 'list'];
    case 'multi':
      return ['frequency', 'list'];
    case 'text':
      return ['list'];
    case 'rank':
      return ['rank', 'win_rate', 'list'];
    case 'best_worst':
      return ['best_worst', 'list'];
    case 'multi_slider':
      return ['scores', 'list'];
  }
}

/**
 * How reviewers' answers to a question are compared for agreement (measure `agreement`): a choice's options as names, a
 * score's values as numbers (a score per item item by item). Null for a question whose answers are not one value each.
 */
export function agreementMetric(question: Pick<Question, 'type'>): AgreementMetric | null {
  switch (question.type) {
    case 'choice':
      return 'nominal';
    case 'scale':
    case 'slider':
    case 'multi_slider':
      return 'interval';
    default:
      return null;
  }
}
