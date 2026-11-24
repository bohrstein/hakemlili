/**
 * The typed wrapper of the insight query of migration 0008 (docs/product/insights.md, "Query contract"). The database
 * answers with counts per group; core's `insightRows` turns them into the page's numbers and intervals.
 *
 * Codes: `forbidden` (not a member of the study's organization), `invalid` (a query core would refuse, a question the
 * form does not have, a measure that does not suit it, a pair or a set broken down by variant).
 */
import { z } from 'zod';
import type { InsightMeasure, InsightQuery, RawInsightRow } from '@hakemli/core';
import { call, shaped, type RpcClient } from './rpc';

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const group = z.record(scalar);
const number = z.coerce.number();

const ROW: Record<InsightMeasure, z.ZodType<RawInsightRow, z.ZodTypeDef, unknown>> = {
  share: z.object({ group, n: number, counts: z.record(number) }),
  distribution: z.object({ group, n: number, counts: z.record(number) }),
  frequency: z.object({ group, n: number, counts: z.record(number) }),
  mean: z.object({ group, n: number, mean: number.nullable(), sd: number.nullable(), median: number.nullable().optional() }),
  win_rate: z.object({
    group,
    n: number,
    pairs: z.array(z.object({ a: z.string(), b: z.string(), a_wins: number, b_wins: number, ties: number, both_bad: number })),
  }),
  rank: z.object({ group, n: number, items: z.record(z.record(number)) }),
  best_worst: z.object({ group, n: number, items: z.record(z.record(number)) }),
  scores: z.object({
    group,
    n: number,
    scores: z.record(z.object({ n: number, mean: number, sd: number.nullable(), median: number })),
    reference: z.string().nullable(),
    against: z.record(z.object({ n: number, mean: number, sd: number.nullable() })),
    reference_high: number.nullable(),
  }),
  agreement: z.object({ group, n: number, units: number, coincidences: z.array(z.object({ a: z.string(), b: z.string(), weight: number })) }),
  cooccurrence: z.object({ group, n: number, together: z.array(z.object({ a: z.string(), b: z.string(), n: number })) }),
  list: z.object({
    group,
    n: number,
    entries: z.array(
      z
        .object({
          task: z.string().uuid(),
          response: z.string().uuid(),
          items: z.array(z.string()),
          variants: z.array(z.string().nullable()),
          outputs: z.array(
            z
              .object({ modality: z.enum(['text', 'image', 'audio', 'video']), key: z.string().optional(), source: z.string().uuid().optional(), text: z.string().optional(), format: z.enum(['plain', 'markdown', 'code']).optional() })
              .nullable(),
          ),
          value: z.unknown(),
          reviewer: z.string().nullable(),
        })
        // The answer as the database stored it (checked against the form when it was written): always there.
        .transform((entry) => ({ ...entry, value: entry.value as unknown })),
    ),
  }),
};

/** `hidden`: groups left out because fewer than five people are in them (a segment's rule, 0024). */
export type RawInsight = { measure: InsightMeasure; question: string; rows: RawInsightRow[]; hidden: number };

/** One insight question, answered with counts per group, in group order. */
export async function insight(client: RpcClient, query: InsightQuery): Promise<RawInsight> {
  const data = await call(client, 'console_insight', { p_query: query });
  const answer = shaped(z.object({ measure: z.string(), question: z.string(), rows: z.array(z.unknown()), hidden: z.number().int().nonnegative().default(0) }), data);
  return { measure: query.measure, question: answer.question, rows: shaped(z.array(ROW[query.measure]), answer.rows), hidden: answer.hidden };
}
