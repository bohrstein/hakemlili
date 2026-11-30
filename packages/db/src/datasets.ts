/**
 * Typed wrappers around the dataset functions of migration 0004 (docs/architecture/data-model.md, "Phase 0: data").
 * Reads are for any member, writes for editors and up.
 */
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export const FIELD_TYPES = ['text', 'number', 'boolean', 'category', 'list', 'date'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_VISIBILITY = ['hidden', 'shown'] as const;
export type FieldVisibility = (typeof FIELD_VISIBILITY)[number];

export type ImportCounts = { lines: number; imported: number; updated: number; rejected: number; mismatched: number; blind: number };
export type ImportStatus = 'running' | 'done' | 'failed';

const counts = z.object({
  lines: z.number().default(0),
  imported: z.number().default(0),
  updated: z.number().default(0),
  rejected: z.number().default(0),
  mismatched: z.number().default(0),
  blind: z.number().default(0),
});
const status = z.enum(['running', 'done', 'failed']);

export type DatasetSummary = {
  id: string;
  connectionId: string;
  connectionName: string;
  slug: string;
  name: string;
  itemCount: number;
  lastImport: { label: string; status: ImportStatus; counts: ImportCounts; startedAt: string } | null;
  createdAt: string;
};

const summaryShape = z.array(
  z.object({
    id: z.string().uuid(),
    connection_id: z.string().uuid(),
    connection_name: z.string(),
    slug: z.string(),
    name: z.string(),
    item_count: z.coerce.number(),
    last_import: z.object({ label: z.string(), status, counts, started_at: instant }).nullable(),
    created_at: instant,
  }),
);

export async function listDatasets(client: RpcClient, orgId: string): Promise<DatasetSummary[]> {
  return shaped(summaryShape, await call(client, 'console_datasets', { p_org: orgId })).map((row) => ({
    id: row.id,
    connectionId: row.connection_id,
    connectionName: row.connection_name,
    slug: row.slug,
    name: row.name,
    itemCount: row.item_count,
    lastImport: row.last_import && { label: row.last_import.label, status: row.last_import.status, counts: row.last_import.counts, startedAt: row.last_import.started_at },
    createdAt: row.created_at,
  }));
}

export type Dataset = { id: string; orgId: string; connectionId: string; connectionName: string; connectionPrefix: string; slug: string; name: string; itemCount: number; createdAt: string };

const datasetShape = z.array(
  z.object({
    id: z.string().uuid(),
    org_id: z.string().uuid(),
    connection_id: z.string().uuid(),
    connection_name: z.string(),
    connection_prefix: z.string(),
    slug: z.string(),
    name: z.string(),
    item_count: z.coerce.number(),
    created_at: instant,
  }),
);

/** One dataset, or null when the caller is not a member of its organization. */
export async function getDataset(client: RpcClient, id: string): Promise<Dataset | null> {
  const row = shaped(datasetShape, await call(client, 'console_dataset', { p_id: id }))[0];
  return row
    ? { id: row.id, orgId: row.org_id, connectionId: row.connection_id, connectionName: row.connection_name, connectionPrefix: row.connection_prefix, slug: row.slug, name: row.name, itemCount: row.item_count, createdAt: row.created_at }
    : null;
}

/** Creates a dataset on a connection of the same organization. Editors and up. `invalid`: the name breaks the rules. */
export async function createDataset(client: RpcClient, orgId: string, connectionId: string, name: string): Promise<string> {
  return shaped(z.string().uuid(), await call(client, 'console_dataset_create', { p_org: orgId, p_connection: connectionId, p_name: name }));
}

export type ImportSource = 'bucket' | 'upload';
export type ImportCursor = { bytes: number; lines: number; skipping: boolean };

export type ImportRecord = {
  id: string;
  orgId: string;
  datasetId: string;
  label: string;
  source: ImportSource;
  sourceRef: string;
  sourceSize: number;
  status: ImportStatus;
  cursor: ImportCursor;
  counts: ImportCounts;
  startedAt: string;
  finishedAt: string | null;
};

const cursor = z.object({ bytes: z.number(), lines: z.number(), skipping: z.boolean().default(false) });
const importShape = z.array(
  z.object({
    id: z.string().uuid(),
    org_id: z.string().uuid(),
    dataset_id: z.string().uuid(),
    label: z.string(),
    source: z.enum(['bucket', 'upload']),
    source_ref: z.string(),
    source_size: z.coerce.number(),
    status,
    cursor,
    counts,
    started_at: instant,
    finished_at: instant.nullable(),
  }),
);

/**
 * Opens an import. Editors and up. `in_use`: another import of this dataset is running. `invalid`: the label, the
 * source or its size breaks the rules.
 */
export async function beginImport(client: RpcClient, datasetId: string, input: { label: string; source: ImportSource; sourceRef: string; sourceSize: number }): Promise<string> {
  return shaped(
    z.string().uuid(),
    await call(client, 'console_import_begin', { p_dataset: datasetId, p_label: input.label, p_source: input.source, p_source_ref: input.sourceRef, p_source_size: input.sourceSize }),
  );
}

export async function getImport(client: RpcClient, id: string): Promise<ImportRecord | null> {
  const row = shaped(importShape, await call(client, 'console_import', { p_id: id }))[0];
  return row
    ? {
        id: row.id,
        orgId: row.org_id,
        datasetId: row.dataset_id,
        label: row.label,
        source: row.source,
        sourceRef: row.source_ref,
        sourceSize: row.source_size,
        status: row.status,
        cursor: row.cursor,
        counts: row.counts,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
      }
    : null;
}

export type ImportSummary = Pick<ImportRecord, 'id' | 'label' | 'source' | 'sourceRef' | 'status' | 'counts' | 'startedAt' | 'finishedAt'>;

export async function listImports(client: RpcClient, datasetId: string): Promise<ImportSummary[]> {
  const rows = shaped(
    z.array(z.object({ id: z.string().uuid(), label: z.string(), source: z.enum(['bucket', 'upload']), source_ref: z.string(), status, counts, started_at: instant, finished_at: instant.nullable() })),
    await call(client, 'console_imports', { p_dataset: datasetId }),
  );
  return rows.map((row) => ({ id: row.id, label: row.label, source: row.source, sourceRef: row.source_ref, status: row.status, counts: row.counts, startedAt: row.started_at, finishedAt: row.finished_at }));
}

export type ImportProblem = { line: number; code: string; at: string | null };

export async function listImportProblems(client: RpcClient, importId: string): Promise<ImportProblem[]> {
  return shaped(z.array(z.object({ line: z.number(), code: z.string(), at: z.string().nullable() })), await call(client, 'console_import_problems', { p_import: importId }));
}

/** A parsed manifest line on its way to the database, with its line number. */
export type ImportRow = Record<string, unknown> & { line: number; id: string };

/** One batch: at most 1,000 rows and 1,000 problems, and where the reader got to. Returns the import's counts so far. */
export async function sendImportBatch(
  client: RpcClient,
  importId: string,
  batch: { rows: readonly ImportRow[]; problems: readonly { line: number; code: string; at?: string }[]; cursor: ImportCursor },
): Promise<ImportCounts> {
  return shaped(counts, await call(client, 'console_import_items', { p_import: importId, p_rows: batch.rows, p_problems: batch.problems, p_cursor: batch.cursor }));
}

export async function finishImport(client: RpcClient, importId: string): Promise<ImportCounts> {
  return shaped(counts, await call(client, 'console_import_finish', { p_import: importId }));
}

export async function failImport(client: RpcClient, importId: string): Promise<void> {
  await call(client, 'console_import_fail', { p_import: importId });
}

export type DatasetField = { key: string; type: FieldType; visibility: FieldVisibility; confirmed: boolean; label: string | null; distinctCount: number; isDimension: boolean };

export async function listFields(client: RpcClient, datasetId: string): Promise<DatasetField[]> {
  const rows = shaped(
    z.array(z.object({ key: z.string(), type: z.enum(FIELD_TYPES), visibility: z.enum(FIELD_VISIBILITY), confirmed: z.boolean(), label: z.string().nullable(), distinct_count: z.number(), is_dimension: z.boolean() })),
    await call(client, 'console_fields', { p_dataset: datasetId }),
  );
  return rows.map((row) => ({ key: row.key, type: row.type, visibility: row.visibility, confirmed: row.confirmed, label: row.label, distinctCount: row.distinct_count, isDimension: row.is_dimension }));
}

/** Confirms or corrects fields. Editors and up. `invalid`: a type or visibility it does not know. */
export async function confirmFields(client: RpcClient, datasetId: string, fields: readonly { key: string; type: FieldType; visibility: FieldVisibility; label: string | null }[]): Promise<void> {
  await call(client, 'console_fields_confirm', { p_dataset: datasetId, p_fields: fields });
}

/** One part of an item. A file has a key and `source`, the connection it is in (D-040); a text has neither. */
export type ItemPart = { slot: 'output' | 'input'; position: number; role: string | null; modality: 'text' | 'image' | 'audio' | 'video'; storageKey: string | null; source: string | null; text: string | null; format: string | null; mime: string | null };
export type Item = { id: string; case: string | null; variant: string | null; fields: Record<string, unknown>; parts: ItemPart[]; importId: string | null };

const itemsShape = z.array(
  z.object({
    id: z.string(),
    case: z.string().nullable(),
    variant: z.string().nullable(),
    fields: z.record(z.unknown()),
    import_id: z.string().uuid().nullable().optional(),
    parts: z.array(
      z.object({
        slot: z.enum(['output', 'input']),
        position: z.number(),
        role: z.string().nullable(),
        modality: z.enum(['text', 'image', 'audio', 'video']),
        storage_key: z.string().nullable(),
        source: z.string().uuid().nullable(),
        text: z.string().nullable(),
        format: z.string().nullable(),
        mime: z.string().nullable(),
      }),
    ),
  }),
);

/** A page of items with their parts, in id order after `after`. `importId` scopes the page to one import. Any member. */
export async function listItems(client: RpcClient, datasetId: string, page: { after?: string | null; limit?: number; importId?: string | null } = {}): Promise<Item[]> {
  // Backward-compat with 0004/0012 (three-arg `console_items`): only add `p_import` when an import filter is actually
  // asked for. PostgREST matches by the set of named arguments, so sending `p_import: null` to a stack that has not
  // applied 0028 yet would be a "no such function" refusal.
  const args: Record<string, unknown> = { p_dataset: datasetId, p_after: page.after ?? null, p_limit: page.limit ?? 20 };
  if (page.importId) args.p_import = page.importId;
  const rows = shaped(itemsShape, await call(client, 'console_items', args));
  return rows.map((row) => ({
    id: row.id,
    case: row.case,
    variant: row.variant,
    fields: row.fields,
    importId: row.import_id ?? null,
    parts: row.parts.map((part) => ({ slot: part.slot, position: part.position, role: part.role, modality: part.modality, storageKey: part.storage_key, source: part.source, text: part.text, format: part.format, mime: part.mime })),
  }));
}

/** Removes an import and the items it brought, if no slice or task uses them. Editors and up. */
export async function removeImport(client: RpcClient, importId: string): Promise<void> {
  await call(client, 'console_import_remove', { p_id: importId });
}
