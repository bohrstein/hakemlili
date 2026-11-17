/**
 * A study's results as JSON: every question, every measure the results page shows for it, with core's numbers and
 * intervals (`insightRows`, seeded as the page seeds them), and reviewer agreement where it applies. What leaves is what
 * a frozen report may hold (`isShareableView`): no answer list and no breakdown or filter by reviewer, so no reviewer's
 * address and no free text reaches a terminal or an agent's context.
 */
import { DIMENSION, agreementMetric, isShareableView, insightRows, measuresFor, type InsightDimension, type InsightMeasure, type InsightRow } from '@hakemli/core';
import { DbError, getStudy, insight, type RpcClient, type StudyRecord } from '@hakemli/db';

export class ViewError extends Error {
  constructor() {
    super('A breakdown must be a field (field:<key>), variant or import; answers by reviewer stay in the console.');
    this.name = 'ViewError';
  }
}

export type QuestionResults = {
  key: string;
  type: string;
  label: string;
  measures: Partial<Record<InsightMeasure, InsightRow[] | { error: string }>>;
};

export type StudyResults = {
  study: { id: string; name: string; status: StudyRecord['status']; layout: string; tasks: number | null };
  by: InsightDimension | null;
  questions: QuestionResults[];
};

export async function studyResults(client: RpcClient, studyId: string, { by = null }: { by?: string | null } = {}): Promise<StudyResults> {
  if (by !== null && !DIMENSION.test(by)) throw new ViewError();
  const dimension = by as InsightDimension | null;
  if (!isShareableView({ by: dimension, filters: {} })) throw new ViewError();
  const study = await getStudy(client, studyId);
  if (!study) throw new DbError('not_found');

  const questions: QuestionResults[] = [];
  for (const question of study.form.questions) {
    const metric = agreementMetric(question);
    const measures = [...measuresFor(question, study.form.layout).filter((measure) => measure !== 'list'), ...(metric ? (['agreement'] as const) : [])];
    const results: QuestionResults['measures'] = {};
    for (const measure of measures) {
      try {
        const raw = await insight(client, { study: study.id, question: question.key, measure, ...(dimension ? { by: [dimension] } : {}) });
        results[measure] = insightRows(measure, raw.rows, { seed: `${study.id}:${question.key}`, ...(metric ? { metric } : {}) });
      } catch (error) {
        // One measure the database will not answer for this view (a pair broken down by variant) leaves the rest.
        if (error instanceof DbError && error.code === 'invalid') results[measure] = { error: 'invalid' };
        else throw error;
      }
    }
    questions.push({ key: question.key, type: question.type, label: question.label, measures: results });
  }
  return { study: { id: study.id, name: study.name, status: study.status, layout: study.form.layout, tasks: study.taskCount }, by: dimension, questions };
}
