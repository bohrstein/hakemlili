/**
 * Typed wrappers around the study functions of migration 0006 (docs/product/studies.md). Reads and the dry run are
 * for any member; saving, publishing and the status for editors and up. The spec goes as it was written and the form
 * as core's `validateSpec` resolved it: the database checks both again.
 *
 * Codes: `invalid` (the spec or form breaks the rules, a named slice is still a draft, nothing to review), `not_found`
 * (no such dataset, slice or study), `in_use` (the study is published, or the move is not in the lifecycle),
 * `conflict` (two new studies took the same slug at once).
 */
import { z } from 'zod';
import { ITEM_SLOTS, type FormDefinition, type ItemSlot, type Layout, type StudyProblem } from '@hakemli/core';
import type { DeskPart } from './desk';
import { call, instant, shaped, type RpcClient } from './rpc';

export const STUDY_STATUSES = ['draft', 'published', 'paused', 'closed'] as const;
export type StudyStatus = (typeof STUDY_STATUSES)[number];

export type StudyReport = { noCase: number; otherVariant: number; missingPartner: number; ambiguous: number; noReference: number };

export type StudyValidation =
  | {
      ok: true;
      items: number;
      tasks: number;
      /** Null without a grouping. */
      groups: number | null;
      report: StudyReport;
      warnings: { hiddenFields: string[]; unknownFields: string[]; blindPaths: number; mixedSources: string[] };
    }
  | { ok: false; problems: StudyProblem[] };

const count = z.coerce.number().int();

const validationShape = z.union([
  z.object({
    ok: z.literal(true),
    items: count,
    tasks: count,
    groups: count.nullable(),
    report: z.object({ no_case: count, other_variant: count, missing_partner: count, ambiguous: count, no_reference: count }),
    warnings: z.object({ hidden_fields: z.array(z.string()), unknown_fields: z.array(z.string()), blind_paths: count, mixed_sources: z.array(z.string()) }),
  }),
  z.object({ ok: z.literal(false), problems: z.array(z.object({ code: z.enum(['not_found', 'not_frozen']), at: z.enum(['dataset', 'slice']) })) }),
]);

/** What a spec would make, now, spending nothing. A dataset or slice that is not there comes back as a problem. */
export async function validateStudy(client: RpcClient, orgId: string, spec: unknown, form: FormDefinition): Promise<StudyValidation> {
  const answer = shaped(validationShape, await call(client, 'console_study_validate', { p_org: orgId, p_spec: spec, p_form: form }));
  if (!answer.ok) return answer;
  return {
    ok: true,
    items: answer.items,
    tasks: answer.tasks,
    groups: answer.groups,
    report: {
      noCase: answer.report.no_case,
      otherVariant: answer.report.other_variant,
      missingPartner: answer.report.missing_partner,
      ambiguous: answer.report.ambiguous,
      noReference: answer.report.no_reference,
    },
    warnings: { hiddenFields: answer.warnings.hidden_fields, unknownFields: answer.warnings.unknown_fields, blindPaths: answer.warnings.blind_paths, mixedSources: answer.warnings.mixed_sources },
  };
}

/** Creates a draft (no id) or changes one. Returns its id. */
export async function saveStudy(client: RpcClient, orgId: string, input: { id?: string; spec: unknown; form: FormDefinition }): Promise<string> {
  return shaped(z.string().uuid(), await call(client, 'console_study_save', { p_org: orgId, p_id: input.id ?? null, p_spec: input.spec, p_form: input.form }));
}

/** Publishes a draft: its tasks and groups are made, and its items and form never change again. */
export async function publishStudy(client: RpcClient, id: string): Promise<{ tasks: number; groups: number | null }> {
  return shaped(z.object({ tasks: count, groups: count.nullable() }), await call(client, 'console_study_publish', { p_id: id }));
}

/** Pauses, resumes (`published`) or closes a published study. The same state again changes nothing. */
export async function setStudyStatus(client: RpcClient, id: string, status: Exclude<StudyStatus, 'draft'>): Promise<void> {
  await call(client, 'console_study_set_status', { p_id: id, p_status: status });
}

export type StudyRow = {
  id: string;
  slug: string;
  name: string;
  status: StudyStatus;
  datasetId: string;
  datasetName: string;
  preset: string;
  layout: Layout;
  taskCount: number | null;
  groupCount: number | null;
  createdAt: string;
  publishedAt: string | null;
  closedAt: string | null;
};

const rowShape = z.array(
  z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    status: z.enum(STUDY_STATUSES),
    dataset_id: z.string().uuid(),
    dataset_name: z.string(),
    preset: z.string(),
    layout: z.enum(['single', 'pair', 'set']),
    task_count: z.number().nullable(),
    group_count: z.number().nullable(),
    created_at: instant,
    published_at: instant.nullable(),
    closed_at: instant.nullable(),
  }),
);

export async function listStudies(client: RpcClient, orgId: string): Promise<StudyRow[]> {
  return shaped(rowShape, await call(client, 'console_studies', { p_org: orgId })).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    datasetId: row.dataset_id,
    datasetName: row.dataset_name,
    preset: row.preset,
    layout: row.layout,
    taskCount: row.task_count,
    groupCount: row.group_count,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    closedAt: row.closed_at,
  }));
}

export type StudyRecord = {
  id: string;
  orgId: string;
  slug: string;
  name: string;
  status: StudyStatus;
  dataset: { id: string; slug: string; name: string };
  slice: { id: string; name: string } | null;
  /** Checked by the database's own rules when it was saved (0006), the shape core's `parseForm` gives. */
  form: FormDefinition;
  /** The document as it was written. */
  spec: Record<string, unknown>;
  taskCount: number | null;
  groupCount: number | null;
  createdAt: string;
  publishedAt: string | null;
  closedAt: string | null;
};

const recordShape = z
  .object({
    id: z.string().uuid(),
    org_id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    status: z.enum(STUDY_STATUSES),
    dataset: z.object({ id: z.string().uuid(), slug: z.string(), name: z.string() }),
    slice: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
    form: z.record(z.unknown()),
    spec: z.record(z.unknown()),
    task_count: z.number().nullable(),
    group_count: z.number().nullable(),
    created_at: instant,
    published_at: instant.nullable(),
    closed_at: instant.nullable(),
  })
  .nullable();

/** One study, or null when there is none the caller may see. */
export async function getStudy(client: RpcClient, id: string): Promise<StudyRecord | null> {
  const row = shaped(recordShape, await call(client, 'console_study', { p_id: id }));
  if (!row) return null;
  return {
    id: row.id,
    orgId: row.org_id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    dataset: row.dataset,
    slice: row.slice,
    form: row.form as FormDefinition,
    spec: row.spec,
    taskCount: row.task_count,
    groupCount: row.group_count,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    closedAt: row.closed_at,
  };
}

const partShape = z
  .object({
    modality: z.enum(['text', 'image', 'audio', 'video']),
    key: z.string().optional(),
    source: z.string().uuid().optional(),
    text: z.string().optional(),
    format: z.enum(['plain', 'markdown', 'code']).optional(),
    mime: z.string().optional(),
    role: z.string().optional(),
  })
  .strict();

const previewShape = z.union([
  z.object({
    ok: z.literal(true),
    tasks: z.array(
      z
        .object({
          seq: count,
          layout: z.enum(['single', 'pair', 'set']),
          items: z.array(z.object({ slot: z.enum(ITEM_SLOTS), parts: z.array(partShape), fields: z.record(z.unknown()) }).strict()).min(1).max(ITEM_SLOTS.length),
          inputs: z.array(partShape),
          reference: partShape.nullable(),
        })
        .strict(),
    ),
  }),
  z.object({ ok: z.literal(false), problems: z.array(z.object({ code: z.enum(['not_found', 'not_frozen']), at: z.enum(['dataset', 'slice']) })) }),
]);

/**
 * A planned task as the desk will show it, before anyone is issued it: its slots (a, then b) with their output parts and
 * the fields the form shows that the dataset marks shown, the inputs the form shows and the reference (of slot a's
 * item). Like a desk task, it never names a variant, a case, an item or a hidden field.
 */
export type PreviewTask = {
  seq: number;
  layout: Layout;
  items: { slot: ItemSlot; parts: DeskPart[]; fields: Record<string, unknown> }[];
  inputs: DeskPart[];
  reference: DeskPart | null;
};

export type StudyPreview = { ok: true; tasks: PreviewTask[] } | { ok: false; problems: StudyProblem[] };

/**
 * The first tasks a spec would make (1 to 20), in their order, as the desk will show them: what "preview as reviewer"
 * shows on the company's own items. Writes nothing; any member. A published study is previewed by naming its frozen
 * slice in the spec. A dataset or slice that is not there comes back as a problem, as in the dry run.
 */
export async function previewStudy(client: RpcClient, orgId: string, spec: unknown, form: FormDefinition, limit = 12): Promise<StudyPreview> {
  return shaped(previewShape, await call(client, 'console_study_preview', { p_org: orgId, p_spec: spec, p_form: form, p_limit: limit }));
}

/** What a study pays and has spent (0023): its reward per task, the answers that earned, their sum, and the whole plan. */
export type StudySpend = { rewardMinor: number | null; currency: string | null; answers: number; spentMinor: number; plannedMinor: number | null };

/** Any member of the study's organization; no reviewer is named. */
export async function studySpend(client: RpcClient, studyId: string): Promise<StudySpend> {
  const data = shaped(
    z
      .object({
        reward_minor: z.number().int().positive().nullable(),
        currency: z.string().nullable(),
        answers: z.number().int().nonnegative(),
        spent_minor: z.number().int().nonnegative(),
        planned_minor: z.number().int().nonnegative().nullable(),
      })
      .strict(),
    await call(client, 'console_study_spend', { p_study: studyId }),
  );
  return { rewardMinor: data.reward_minor, currency: data.currency, answers: data.answers, spentMinor: data.spent_minor, plannedMinor: data.planned_minor };
}
