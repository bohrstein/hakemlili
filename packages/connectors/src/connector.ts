/**
 * The bucket connector: signing and bounded reads of a customer's bucket (docs/architecture/bucket-access.md), in S3 or
 * Google Cloud Storage by the connection's provider (D-040, D-041). Bytes of customer media never pass through here
 * beyond the capped `readRange`: we sign a link and the caller redirects. The package does not log; callers do.
 */
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isAllowedStorageKey, isValidStorageKey } from '@hakemli/core';
import { runConnectionCheck, type CheckOptions, type CheckResult } from './check';
import { isGcs, parseConnection, type Connection, type S3Connection } from './connection';
import { AWS_REQUEST_LIMITS, type CredentialSource, type Credentials } from './credentials';
import { ConnectorError, fromAwsError } from './errors';
import type { GcsAccess } from './gcsAccess';
import { createGcsStorage, type GcsStorage } from './gcsStorage';

export const DEFAULT_LINK_SECONDS = 900;
export const MAX_LINK_SECONDS = 3600;
/** Chained role sessions last at most an hour; 2700 s keeps `remaining > lifetime + 60 s` satisfiable after a refresh. */
export const MAX_LINK_SECONDS_TEMPORARY = 2700;
export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 1000;
export const MAX_RANGE_BYTES = 8 * 1024 * 1024;

export type ListedObject = { key: string; size: number; lastModified: Date | null };
export type ListResult = { objects: ListedObject[]; cursor?: string };
export type ObjectHead = { size: number; contentType: string | null; etag: string | null; lastModified: Date | null };

export type Connector = {
  presignGet(connection: Connection, key: string, options?: { expiresIn?: number }): Promise<string>;
  list(connection: Connection, options?: { prefix?: string; limit?: number; cursor?: string }): Promise<ListResult>;
  head(connection: Connection, key: string): Promise<ObjectHead | null>;
  readRange(connection: Connection, key: string, range: { start: number; end: number }): Promise<Uint8Array>;
  checkConnection(connection: Connection, options: CheckOptions): Promise<CheckResult>;
};

export type ConnectorOptions = {
  /** AWS credentials for S3 connections; without it they fail with `credentials_failed` (`NotConfigured`). */
  source?: CredentialSource | null;
  /** Our reader for Google Cloud Storage connections; the same without it. At least one of the two. */
  gcs?: GcsAccess | null;
  now?: () => Date;
  fetch?: typeof fetch;
};

const notConfigured = () => new ConnectorError('credentials_failed', { detail: 'NotConfigured', note: 'This server has no credential source for this cloud.' });

function requireKey(connection: Connection, key: string): void {
  if (!isAllowedStorageKey(key, [connection.prefix])) throw new ConnectorError('invalid_key');
}

function s3For(connection: S3Connection, credentials: Credentials): S3Client {
  // Never an endpoint: the region alone decides the host.
  return new S3Client({
    region: connection.region,
    requestHandler: AWS_REQUEST_LIMITS,
    credentials: {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      sessionToken: credentials.sessionToken,
      expiration: credentials.expiresAt,
    },
  });
}

function integerIn(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new ConnectorError('invalid_options');
  return value;
}

export function createConnector({ source = null, gcs = null, now = () => new Date(), fetch: fetchImpl = (...args) => globalThis.fetch(...args) }: ConnectorOptions): Connector {
  if (!source && !gcs) throw new ConnectorError('invalid_config', { note: 'The connector needs a credential source for S3, a reader for Google Cloud Storage, or both.' });
  const gcsStorage: GcsStorage | null = gcs ? createGcsStorage({ access: gcs, fetch: fetchImpl, now }) : null;
  const gcsFor = (): GcsStorage => {
    if (!gcsStorage) throw notConfigured();
    return gcsStorage;
  };

  async function credentialsFor(connection: S3Connection, validForSeconds = 0): Promise<Credentials> {
    if (!source) throw notConfigured();
    // Sources throw ConnectorError of their own; anything else is reported without its message.
    try {
      return await source.credentialsFor(connection, { validForSeconds });
    } catch (error) {
      if (error instanceof ConnectorError) throw error;
      throw new ConnectorError('credentials_failed');
    }
  }

  const connector: Connector = {
    async presignGet(input, key, options = {}) {
      const connection = parseConnection(input);
      requireKey(connection, key);
      const expiresIn = integerIn(options.expiresIn, DEFAULT_LINK_SECONDS, 1, MAX_LINK_SECONDS);
      // Google signs with the reader's own key: the link lives as long as it says, whatever the token's lifetime.
      if (isGcs(connection)) return gcsFor().presignGet(connection, key, expiresIn);
      const credentials = await credentialsFor(connection, expiresIn);
      if (credentials.expiresAt) {
        if (expiresIn > MAX_LINK_SECONDS_TEMPORARY) {
          throw new ConnectorError('invalid_options', { note: `With temporary credentials a link lasts at most ${MAX_LINK_SECONDS_TEMPORARY} seconds.` });
        }
        // A link must never outlive the credentials that signed it.
        if (credentials.expiresAt.getTime() - now().getTime() <= expiresIn * 1000) {
          throw new ConnectorError('credentials_failed', { detail: 'ShortLived' });
        }
      }
      try {
        return await getSignedUrl(s3For(connection, credentials), new GetObjectCommand({ Bucket: connection.bucket, Key: key }), { expiresIn });
      } catch (error) {
        throw fromAwsError(error);
      }
    },

    async list(input, options = {}) {
      const connection = parseConnection(input);
      const limit = integerIn(options.limit, DEFAULT_LIST_LIMIT, 1, MAX_LIST_LIMIT);
      const home = `${connection.prefix}/`;
      let requested = home;
      if (options.prefix !== undefined) {
        const bare = options.prefix.endsWith('/') ? options.prefix.slice(0, -1) : options.prefix;
        const under = bare === connection.prefix || bare.startsWith(home);
        if (!isValidStorageKey(bare) || !under) throw new ConnectorError('invalid_key');
        // The connection prefix always keeps its slash, so the customer's `s3:prefix` condition (`<prefix>/*`) matches.
        requested = bare === connection.prefix ? home : options.prefix;
      }
      if (options.cursor !== undefined && (typeof options.cursor !== 'string' || options.cursor.length === 0 || options.cursor.length > 2048)) {
        throw new ConnectorError('invalid_options');
      }
      if (isGcs(connection)) return gcsFor().list(connection, requested, limit, options.cursor);
      const credentials = await credentialsFor(connection);
      try {
        const out = await s3For(connection, credentials).send(
          new ListObjectsV2Command({ Bucket: connection.bucket, Prefix: requested, MaxKeys: limit, ContinuationToken: options.cursor }),
        );
        const objects: ListedObject[] = [];
        for (const item of out.Contents ?? []) {
          if (item.Key && isAllowedStorageKey(item.Key, [connection.prefix])) {
            objects.push({ key: item.Key, size: item.Size ?? 0, lastModified: item.LastModified ?? null });
          }
        }
        return out.IsTruncated && out.NextContinuationToken ? { objects, cursor: out.NextContinuationToken } : { objects };
      } catch (error) {
        throw fromAwsError(error);
      }
    },

    async head(input, key) {
      const connection = parseConnection(input);
      requireKey(connection, key);
      if (isGcs(connection)) return gcsFor().head(connection, key);
      const credentials = await credentialsFor(connection);
      try {
        const out = await s3For(connection, credentials).send(new HeadObjectCommand({ Bucket: connection.bucket, Key: key }));
        return { size: out.ContentLength ?? 0, contentType: out.ContentType ?? null, etag: out.ETag ?? null, lastModified: out.LastModified ?? null };
      } catch (error) {
        const mapped = fromAwsError(error);
        if (mapped.code === 'not_found') return null;
        throw mapped;
      }
    },

    async readRange(input, key, range) {
      const connection = parseConnection(input);
      requireKey(connection, key);
      const { start, end } = range;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) throw new ConnectorError('invalid_range');
      if (end - start + 1 > MAX_RANGE_BYTES) throw new ConnectorError('range_too_large');
      if (isGcs(connection)) return gcsFor().readRange(connection, key, { start, end }, MAX_RANGE_BYTES);
      const credentials = await credentialsFor(connection);
      try {
        const out = await s3For(connection, credentials).send(
          new GetObjectCommand({ Bucket: connection.bucket, Key: key, Range: `bytes=${start}-${end}` }),
        );
        // A server that ignores Range must not turn this into a proxy for the whole object.
        if ((out.ContentLength ?? 0) > MAX_RANGE_BYTES) throw new ConnectorError('range_too_large');
        if (!out.Body) return new Uint8Array(0);
        const bytes = await out.Body.transformToByteArray();
        if (bytes.byteLength > MAX_RANGE_BYTES) throw new ConnectorError('range_too_large');
        return bytes;
      } catch (error) {
        throw fromAwsError(error);
      }
    },

    async checkConnection(input, options) {
      const connection = parseConnection(input);
      const reader = gcs && gcsStorage ? { readerToken: () => gcs.readerToken(), verifyOwnership: gcsStorage.verifyOwnership } : null;
      return await runConnectionCheck({ source, gcs: reader, connector, fetch: fetchImpl }, connection, options);
    },
  };
  return connector;
}
