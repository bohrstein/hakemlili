/**
 * Typed wrappers around the report and share-link functions of migration 0009 (docs/architecture/security.md, "Share
 * links"). The console's are called as the signed-in person; `share_open` and `share_media_ok` as a visitor with the
 * anonymous key, by the share server.
 */
import { STORAGE_PROVIDERS, type StorageProvider } from '@hakemli/core';
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export type ShareLinkRecord = {
  id: string;
  recipient: string;
  createdAt: string;
  createdBy: string | null;
  expiresAt: string;
  revokedAt: string | null;
  opens: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  /** Plaintext token (0029). Null for links created before the migration. */
  token: string | null;
};

export type ReportRecord = {
  id: string;
  slug: string;
  title: string;
  kind: 'html' | 'snapshot';
  studyId: string | null;
  /** The study a snapshot froze, by its name. */
  studyName: string | null;
  sizeBytes: number;
  scripts: number;
  media: number;
  connection: { id: string; name: string } | null;
  publishedAt: string;
  publishedBy: string | null;
  links: ShareLinkRecord[];
};

const linkShape = z.object({
  id: z.string().uuid(),
  recipient: z.string(),
  created_at: instant,
  created_by: z.string().nullable(),
  expires_at: instant,
  revoked_at: instant.nullable(),
  opens: z.number().int(),
  first_opened_at: instant.nullable(),
  last_opened_at: instant.nullable(),
  token: z.string().nullable(),
});

const reportShape = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  kind: z.enum(['html', 'snapshot']),
  study: z.string().uuid().nullable(),
  study_name: z.string().nullable(),
  size_bytes: z.number().int(),
  scripts: z.number().int(),
  media: z.number().int(),
  connection: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
  published_at: instant,
  published_by: z.string().nullable(),
  links: z.array(linkShape),
});

/** An organization's reports, newest first, with their links. Any member. */
export async function listReports(client: RpcClient, orgId: string): Promise<ReportRecord[]> {
  return shaped(z.array(reportShape), await call(client, 'console_reports', { p_org: orgId })).map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    kind: row.kind,
    studyId: row.study,
    studyName: row.study_name,
    sizeBytes: row.size_bytes,
    scripts: row.scripts,
    media: row.media,
    connection: row.connection,
    publishedAt: row.published_at,
    publishedBy: row.published_by,
    links: row.links.map((link) => ({
      id: link.id,
      recipient: link.recipient,
      createdAt: link.created_at,
      createdBy: link.created_by,
      expiresAt: link.expires_at,
      revokedAt: link.revoked_at,
      opens: link.opens,
      firstOpenedAt: link.first_opened_at,
      lastOpenedAt: link.last_opened_at,
      token: link.token,
    })),
  }));
}

export type ReportInput = {
  slug: string;
  title: string;
  sealed: string;
  scriptHashes: readonly string[];
  sizeBytes: number;
  connectionId: string | null;
  keys: readonly string[];
  studyId?: string | null;
  /** `snapshot`: a frozen results view of `studyId`, with no connection, keys or scripts. */
  kind?: 'html' | 'snapshot';
};

/**
 * Puts a sealed report up, or replaces the one with the same slug (its links keep working). Editors and up.
 * `invalid`: a field breaks the rules or a key lies outside the connection; `not_found`: no such connection or study.
 */
export async function publishReport(client: RpcClient, orgId: string, input: ReportInput): Promise<string> {
  return shaped(
    z.string().uuid(),
    await call(client, 'console_report_publish', {
      p_org: orgId,
      p_slug: input.slug,
      p_title: input.title,
      p_sealed: input.sealed,
      p_script_hashes: [...input.scriptHashes],
      p_size: input.sizeBytes,
      p_connection: input.connectionId,
      p_keys: [...input.keys],
      p_study: input.studyId ?? null,
      p_kind: input.kind ?? 'html',
    }),
  );
}

export async function removeReport(client: RpcClient, reportId: string): Promise<void> {
  await call(client, 'console_report_remove', { p_id: reportId });
}

/** A new link for one recipient. Sends the plaintext token; the database stores it and computes its hash. Editors and up. */
export async function createShareLink(client: RpcClient, reportId: string, input: { token: string; recipient: string; days: number }): Promise<{ id: string; expiresAt: string }> {
  const row = shaped(
    z.object({ id: z.string().uuid(), expires_at: instant }),
    await call(client, 'console_link_create', { p_report: reportId, p_token: input.token, p_recipient: input.recipient, p_days: input.days }),
  );
  return { id: row.id, expiresAt: row.expires_at };
}

/** Stops a link now; a revoked one stays revoked. Editors and up. */
export async function revokeShareLink(client: RpcClient, linkId: string): Promise<void> {
  await call(client, 'console_link_revoke', { p_id: linkId });
}

/**
 * Moves a live or expired link's expiry to `now() + days` (1 to 90), so an expired link comes back to life with a
 * fresh clock. The token and the opens stay as they are; a revoked link refuses (0027_link_extend.sql). Editors and up.
 * Returns the new `expires_at` as an ISO string.
 */
export async function extendShareLink(client: RpcClient, linkId: string, days: number): Promise<string> {
  return shaped(instant, await call(client, 'console_link_extend', { p_id: linkId, p_days: days }));
}

/** A bucket a report shows files of: S3's with its region, Google Cloud Storage's without (D-041). */
export type ReportBucket = { provider: StorageProvider; bucket: string; region: string | null };
export type OpenedReport = { orgId: string; slug: string; kind: 'html' | 'snapshot'; sealed: string; scriptHashes: string[]; buckets: ReportBucket[] };

/** The report a live link opens, counting the opening; null for any other secret. A visitor's call. */
export async function openShared(client: RpcClient, token: string): Promise<OpenedReport | null> {
  const row = shaped(
    z
      .object({
        org: z.string().uuid(),
        slug: z.string(),
        kind: z.enum(['html', 'snapshot']),
        sealed: z.string(),
        script_hashes: z.array(z.string()),
        buckets: z.array(z.object({ provider: z.enum(STORAGE_PROVIDERS), bucket: z.string(), region: z.string().nullable().default(null) })),
      })
      .nullable(),
    await call(client, 'share_open', { p_token: token }),
  );
  return row ? { orgId: row.org, slug: row.slug, kind: row.kind, sealed: row.sealed, scriptHashes: row.script_hashes, buckets: row.buckets } : null;
}

export type SharedConnection = { id: string; provider: StorageProvider; bucket: string; region: string | null; prefix: string; roleArn: string | null; externalId: string };

/** The connection to sign one object of a live link's report through, or null when the link or the object is not. */
export async function sharedMedia(client: RpcClient, token: string, key: string): Promise<SharedConnection | null> {
  const row = shaped(
    z
      .object({ id: z.string().uuid(), provider: z.enum(STORAGE_PROVIDERS), bucket: z.string(), region: z.string().nullable(), prefix: z.string(), role_arn: z.string().nullable(), external_id: z.string() })
      .nullable(),
    await call(client, 'share_media_ok', { p_token: token, p_key: key }),
  );
  return row ? { id: row.id, provider: row.provider, bucket: row.bucket, region: row.region, prefix: row.prefix, roleArn: row.role_arn, externalId: row.external_id } : null;
}
