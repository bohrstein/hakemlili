/**
 * POST /api/studies/:id/snapshot as a plain function (docs/product/insights.md, "Frozen snapshot"). Asks the database
 * now, as the caller, for every question of the study under the view (the same measures as the results page), keeps the
 * counts in core's snapshot shape, seals it with the vault key and publishes it as a report of kind `snapshot`. Links to
 * it are made like any report's. Nothing that names a reviewer leaves: core's snapshot keeps no answer of a list, and a
 * view by reviewer is refused.
 */
import { DIMENSION, REPORT_LIMITS, agreementMetric, hasRole, isShareableView, reportSlug, sealBinding, snapshotQuestion, type InsightDimension, type InsightMeasure, type InsightQuery, type InsightScalar, type RateLimiter, type ResultsSnapshot, type Role } from '@hakemli/core';
import { seal } from '@hakemli/core/node';
import { DbError, type DatasetField, type RawInsight, type ReportInput, type StudyRecord } from '@hakemli/db';
import { z } from 'zod';
import { logEvent, type LogFields } from './log';

export type SnapshotDeps = {
  userId(): Promise<string | null>;
  study(id: string): Promise<StudyRecord | null>;
  roleIn(orgId: string): Promise<Role | null>;
  fields(datasetId: string): Promise<DatasetField[]>;
  insight(query: InsightQuery): Promise<RawInsight>;
  publish(orgId: string, input: ReportInput): Promise<string>;
  vaultKey: string;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status: number, code: string) => json(status, { error: code, code });

const dimension = z.string().regex(DIMENSION) as unknown as z.ZodType<InsightDimension>;
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const body = z.object({
  title: z.string().trim().min(1).max(REPORT_LIMITS.titleLength),
  by: dimension.nullable(),
  filters: z.record(dimension, z.array(scalar).min(1).max(100)),
});

function refused(error: unknown): Response {
  if (error instanceof DbError) {
    if (error.code === 'signed_out') return fail(401, 'signed_out');
    if (error.code === 'forbidden') return fail(403, 'forbidden');
    if (error.code === 'invalid') return fail(400, 'invalid');
    if (error.code === 'not_found') return fail(404, 'not_found');
  }
  return fail(503, 'unavailable');
}

/** A slug of the title and the moment, so two freezes of one study never replace each other. */
export function snapshotSlug(title: string, now: number): string {
  const stamp = now.toString(36);
  return `${reportSlug(title).slice(0, 39 - stamp.length).replace(/-+$/, '')}-${stamp}`;
}

export async function freezeView(studyId: string, input: unknown, deps: SnapshotDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const user = await deps.userId();
  if (!user) return fail(401, 'signed_out');
  if (!deps.limiter.take(user, deps.now())) return fail(429, 'too_often');
  const parsed = body.safeParse(input);
  if (!UUID.test(studyId) || !parsed.success) return fail(400, 'invalid');
  const view = { by: parsed.data.by, filters: parsed.data.filters as Partial<Record<InsightDimension, InsightScalar[]>> };
  if (!isShareableView(view)) return fail(400, 'personal');

  let study: StudyRecord | null;
  try {
    study = await deps.study(studyId);
  } catch (error) {
    return refused(error);
  }
  if (!study) return fail(404, 'not_found');
  if (!hasRole(await deps.roleIn(study.orgId), 'editor')) return fail(403, 'forbidden');
  if (study.status === 'draft') return fail(409, 'draft');
  // A pair's variants are what it compares: the database refuses them as a dimension.
  if (study.form.layout === 'pair' && (view.by === 'variant' || 'variant' in view.filters)) return fail(400, 'invalid');
  if (!deps.vaultKey) {
    log('reports.not_configured', {});
    return fail(503, 'not_configured');
  }

  const snapshotQuestions = [];
  try {
    const fields = await deps.fields(study.dataset.id);
    const dimensions: Record<string, string> = {};
    for (const used of [view.by, ...Object.keys(view.filters)]) {
      if (!used?.startsWith('field:')) continue;
      const key = used.slice('field:'.length);
      dimensions[used] = fields.find((field) => field.key === key)?.label ?? key;
    }
    for (const question of study.form.questions) {
      const ask = (measure: InsightMeasure, by: InsightDimension | null) =>
        deps.insight({ study: study.id, question: question.key, measure, ...(by ? { by: [by] } : {}), ...(Object.keys(view.filters).length > 0 ? { filters: view.filters } : {}) });
      const frozen = snapshotQuestion(question, study.form.layout, { overall: [], breakdown: null, spread: null });
      const overall = (await ask(frozen.measure, null)).rows;
      const breakdown = view.by ? (await ask(frozen.measure, view.by)).rows : null;
      // The card's second count: the spread under a mean, a ranking's duels.
      const second: InsightMeasure | null = question.type === 'scale' || question.type === 'slider' ? 'distribution' : question.type === 'rank' ? 'win_rate' : null;
      const spread = second ? (await ask(second, null)).rows : null;
      // How much the reviewers agreed (counts only), and a multi's labels picked together.
      const agreement = agreementMetric(question) ? (await ask('agreement', null)).rows : undefined;
      const together = question.type === 'multi' ? (await ask('cooccurrence', null)).rows : undefined;
      snapshotQuestions.push(snapshotQuestion(question, study.form.layout, { overall, breakdown, spread, ...(agreement ? { agreement } : {}), ...(together ? { together } : {}) }));
    }
    const snapshot: ResultsSnapshot = {
      version: 1,
      study: { id: study.id, name: study.name, layout: study.form.layout },
      view,
      dimensions,
      frozenAt: new Date(deps.now()).toISOString(),
      questions: snapshotQuestions,
    };
    const document = JSON.stringify(snapshot);
    const slug = snapshotSlug(parsed.data.title, deps.now());
    const sealed = seal(document, sealBinding(study.orgId, slug), deps.vaultKey);
    const id = await deps.publish(study.orgId, {
      slug,
      title: parsed.data.title,
      sealed,
      scriptHashes: [],
      sizeBytes: Buffer.byteLength(document, 'utf8'),
      connectionId: null,
      keys: [],
      studyId: study.id,
      kind: 'snapshot',
    });
    log('reports.frozen', { report: id, questions: snapshotQuestions.length });
    return json(201, { id, slug, title: parsed.data.title });
  } catch (error) {
    return refused(error);
  }
}
