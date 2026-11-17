/**
 * Typed wrappers around the connection functions of migration 0003 (docs/architecture/data-model.md). Reads are for
 * any member; writes for editors and up; the media grant decides which keys a member may read.
 */
import { CHECK_FAILURES, CONNECTION_CHECKS, STORAGE_PROVIDERS, type CheckFailure, type ConnectionCheckName, type StorageProvider } from '@hakemli/core';
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export type ConnectionCheck = {
  ok: boolean;
  failed?: ConnectionCheckName;
  code?: CheckFailure;
  passed: ConnectionCheckName[];
  skipped: ConnectionCheckName[];
};

export type ConnectionRecord = {
  id: string;
  /** The cloud (D-041). A connection stays in it. */
  provider: StorageProvider;
  name: string;
  bucket: string;
  /** S3's region; null for Google Cloud Storage. */
  region: string | null;
  prefix: string;
  roleArn: string | null;
  externalId: string;
  lastCheck: ConnectionCheck | null;
  checkedAt: string | null;
  createdAt: string;
};

const checkName = z.enum(CONNECTION_CHECKS);
const checkShape = z.object({
  ok: z.boolean(),
  failed: checkName.optional(),
  code: z.enum(CHECK_FAILURES).optional(),
  passed: z.array(checkName).default([]),
  skipped: z.array(checkName).default([]),
});

const provider = z.enum(STORAGE_PROVIDERS);

const rowShape = z.object({
  id: z.string().uuid(),
  provider,
  name: z.string(),
  bucket: z.string(),
  region: z.string().nullable(),
  prefix: z.string(),
  role_arn: z.string().nullable(),
  external_id: z.string(),
  last_check: checkShape.nullable(),
  checked_at: instant.nullable(),
  created_at: instant,
});

function record(row: z.infer<typeof rowShape>): ConnectionRecord {
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    bucket: row.bucket,
    region: row.region,
    prefix: row.prefix,
    roleArn: row.role_arn,
    externalId: row.external_id,
    lastCheck: row.last_check,
    checkedAt: row.checked_at,
    createdAt: row.created_at,
  };
}

/** The connections of an organization, by name. Any member. */
export async function listConnections(client: RpcClient, orgId: string): Promise<ConnectionRecord[]> {
  return shaped(z.array(rowShape), await call(client, 'console_connections', { p_org: orgId })).map(record);
}

/** One connection and its organization, or null when the caller is not a member of that organization. */
export async function getConnection(client: RpcClient, id: string): Promise<(ConnectionRecord & { orgId: string }) | null> {
  const rows = shaped(z.array(rowShape.extend({ org_id: z.string().uuid() })), await call(client, 'console_connection', { p_id: id }));
  const row = rows[0];
  return row ? { ...record(row), orgId: row.org_id } : null;
}

/** A connection to save. Without `provider` it is S3's; Google Cloud Storage's has no region and no role. */
export type ConnectionInput = { provider?: StorageProvider; name: string; bucket: string; region: string | null; prefix: string; roleArn: string | null };

/**
 * Creates a connection (no `id`) or changes one. Editors and up. `invalid`: a field breaks the rules the database
 * checks. `conflict`: the name is taken in this organization. Returns the connection's id.
 */
export async function saveConnection(client: RpcClient, orgId: string, input: ConnectionInput & { id?: string }): Promise<string> {
  const data = await call(client, 'console_connection_save', {
    p_org: orgId,
    p_id: input.id ?? null,
    p_provider: input.provider ?? 's3',
    p_name: input.name,
    p_bucket: input.bucket,
    p_region: input.region,
    p_prefix: input.prefix,
    p_role_arn: input.roleArn,
  });
  return shaped(z.string().uuid(), data);
}

/** Records the outcome of a connection check. Editors and up; the database keeps only the known fields. */
export async function recordCheck(client: RpcClient, id: string, check: ConnectionCheck): Promise<void> {
  await call(client, 'console_connection_checked', { p_id: id, p_result: check });
}

/** Removes a connection. Editors and up. */
export async function removeConnection(client: RpcClient, id: string): Promise<void> {
  await call(client, 'console_connection_remove', { p_id: id });
}

export type MediaGrant = {
  connection: { id: string; provider: StorageProvider; bucket: string; region: string | null; prefix: string; roleArn: string | null; externalId: string };
  /** The asked-for keys the caller may read, each once. */
  keys: string[];
};

const grantShape = z
  .object({
    connection: z.object({
      id: z.string().uuid(),
      provider,
      bucket: z.string(),
      region: z.string().nullable(),
      prefix: z.string(),
      role_arn: z.string().nullable(),
      external_id: z.string(),
    }),
    keys: z.array(z.string()),
  })
  .nullable();

/**
 * Which of these keys of this connection may the caller read? Null when the caller cannot see the connection at all.
 * One to a hundred keys at a time.
 */
export async function mediaGrant(client: RpcClient, connectionId: string, keys: readonly string[]): Promise<MediaGrant | null> {
  const grant = shaped(grantShape, await call(client, 'console_media_grant', { p_connection: connectionId, p_keys: keys }));
  if (!grant) return null;
  const { connection } = grant;
  return {
    connection: { id: connection.id, provider: connection.provider, bucket: connection.bucket, region: connection.region, prefix: connection.prefix, roleArn: connection.role_arn, externalId: connection.external_id },
    keys: grant.keys,
  };
}
