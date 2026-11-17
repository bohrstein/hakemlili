/**
 * Typed wrappers around the slice functions of migration 0005 (docs/product/studies.md, "Slice"). Reads are for any
 * member, writes for editors and up. `in_use`: the slice is frozen and cannot change.
 */
import { z } from 'zod';
import type { SliceDefinition } from '@hakemli/core';
import { call, instant, shaped, type RpcClient } from './rpc';

export type SliceRecord = { id: string; name: string; definition: SliceDefinition; itemCount: number | null; frozenAt: string | null; createdAt: string };

const sliceShape = z.array(
  z.object({
    id: z.string().uuid(),
    name: z.string(),
    definition: z.record(z.unknown()),
    item_count: z.number().nullable(),
    frozen_at: instant.nullable(),
    created_at: instant,
  }),
);

export async function listSlices(client: RpcClient, datasetId: string): Promise<SliceRecord[]> {
  return shaped(sliceShape, await call(client, 'console_slices', { p_dataset: datasetId })).map((row) => ({
    id: row.id,
    name: row.name,
    // Written by the database's own check (0005), the same rules as core's schema.
    definition: row.definition as SliceDefinition,
    itemCount: row.item_count,
    frozenAt: row.frozen_at,
    createdAt: row.created_at,
  }));
}

export type SlicePreview = { count: number; first: string[]; missing: number };

/** What a definition selects now. `invalid`: the definition breaks the rules. */
export async function previewSlice(client: RpcClient, datasetId: string, definition: SliceDefinition): Promise<SlicePreview> {
  return shaped(z.object({ count: z.number(), first: z.array(z.string()), missing: z.number() }), await call(client, 'console_slice_preview', { p_dataset: datasetId, p_definition: definition }));
}

/** Creates a draft (no id) or changes one. `conflict`: the name is taken in this dataset. `in_use`: the slice is frozen. */
export async function saveSlice(client: RpcClient, datasetId: string, input: { id?: string; name: string; definition: SliceDefinition }): Promise<string> {
  return shaped(
    z.string().uuid(),
    await call(client, 'console_slice_save', { p_dataset: datasetId, p_id: input.id ?? null, p_name: input.name, p_definition: input.definition }),
  );
}

/** Freezes a draft and returns its number of items. `invalid`: it selects nothing. `in_use`: it is frozen already. */
export async function freezeSlice(client: RpcClient, id: string): Promise<number> {
  return shaped(z.number().int(), await call(client, 'console_slice_freeze', { p_id: id }));
}

export async function removeSlice(client: RpcClient, id: string): Promise<void> {
  await call(client, 'console_slice_remove', { p_id: id });
}

export async function listSliceItems(client: RpcClient, sliceId: string, page: { after?: number; limit?: number } = {}): Promise<{ position: number; id: string }[]> {
  return shaped(z.array(z.object({ position: z.number(), id: z.string() })), await call(client, 'console_slice_items', { p_slice: sliceId, p_after: page.after ?? 0, p_limit: page.limit ?? 50 }));
}

export type FieldValue = { value: string | number | boolean; items: number };

/** The values a field takes, most common first (at most 50), for building a filter. */
export async function listFieldValues(client: RpcClient, datasetId: string, key: string): Promise<FieldValue[]> {
  return shaped(z.array(z.object({ value: z.union([z.string(), z.number(), z.boolean()]), items: z.coerce.number() })), await call(client, 'console_field_values', { p_dataset: datasetId, p_key: key }));
}

export async function listVariants(client: RpcClient, datasetId: string): Promise<{ variant: string; items: number }[]> {
  return shaped(z.array(z.object({ variant: z.string(), items: z.coerce.number() })), await call(client, 'console_dataset_variants', { p_dataset: datasetId }));
}
