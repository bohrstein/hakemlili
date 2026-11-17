'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { insightRows, type AgreementMetric, type InsightDimension, type InsightMeasure, type InsightRow, type InsightScalar, type RawInsightRow } from '@hakemli/core';
import { insight } from '@hakemli/db';
import { browserSupabase } from '@/lib/supabase/browser';

export type InsightAsk = {
  study: string;
  question: string;
  measure: InsightMeasure;
  by?: InsightDimension | null;
  filters: Partial<Record<InsightDimension, InsightScalar[]>>;
  /** For agreement: how answers are compared (the question's `agreementMetric`). Not sent to the database. */
  metric?: AgreementMetric;
};

/**
 * One insight question from the database (`console_insight`), and the page's rows from it (core's `insightRows`, its
 * bootstrap seeded by the study and question, so the same results draw the same intervals).
 */
export function useInsight(ask: InsightAsk | null): { raw: RawInsightRow[] | undefined; rows: InsightRow[] | undefined; loading: boolean; failed: boolean } {
  const query = useQuery({
    // The metric is core's business: the same counts, asked once.
    queryKey: ['insight', ask && { ...ask, metric: undefined }],
    enabled: ask !== null,
    queryFn: () =>
      insight(browserSupabase(), {
        study: (ask as InsightAsk).study,
        question: (ask as InsightAsk).question,
        measure: (ask as InsightAsk).measure,
        ...((ask as InsightAsk).by ? { by: [(ask as InsightAsk).by as InsightDimension] } : {}),
        ...(Object.keys((ask as InsightAsk).filters).length > 0 ? { filters: (ask as InsightAsk).filters } : {}),
      }),
  });
  const rows = useMemo(() => (query.data && ask ? insightRows(ask.measure, query.data.rows, { seed: `${ask.study}:${ask.question}`, ...(ask.metric ? { metric: ask.metric } : {}) }) : undefined), [query.data, ask]);
  return { raw: query.data?.rows, rows, loading: query.isPending && ask !== null, failed: query.isError };
}
