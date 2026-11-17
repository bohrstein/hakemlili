/**
 * Google Cloud Storage for the connector (docs/architecture/bucket-access.md, "Google Cloud Storage"; D-041): V4 signed
 * links, listing, an object's metadata and capped reads, through the JSON API with the reader's token.
 *
 * Our reader account may read many companies' buckets, so nothing is read or signed for a connection until its folder
 * holds the connection's marker file (`ownershipMarkerKey`), which only someone who writes to the bucket can put there.
 * That is the external id of the AWS chain in another form: typing a stranger's bucket into a connection reads nothing.
 */
import { createHash } from 'node:crypto';
import { GCS_HOST, isAllowedStorageKey, isValidStorageKey, ownershipMarkerKey } from '@hakemli/core';
import type { GcsConnection } from './connection';
import { ConnectorError } from './errors';
import type { GcsAccess } from './gcsAccess';

const JSON_API = `https://${GCS_HOST}/storage/v1/b/`;
const REQUEST_TIMEOUT_MS = 15_000;
/** A verified marker is trusted this long before it is looked at again. */
export const OWNERSHIP_TTL_MS = 10 * 60_000;
export const SIGNING_ALGORITHM = 'GOOG4-RSA-SHA256';

/** RFC 3986: everything but letters, digits and `-._~` is percent-encoded, as Google's canonical request wants. */
export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** `20261115T120000Z` and `20261115` of a moment. */
function stamps(at: Date): { datetime: string; date: string } {
  const datetime = at.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
  return { datetime, date: datetime.slice(0, 8) };
}

export type SigningInput = { reader: string; bucket: string; key: string; expiresIn: number; at: Date };

/**
 * The canonical request and the string to sign of a V4 signed GET, path-style, with only `host` signed. Google's rules:
 * https://cloud.google.com/storage/docs/authentication/canonical-requests and .../signatures.
 */
export function gcsSigningParts(input: SigningInput): { path: string; query: string; canonicalRequest: string; stringToSign: string } {
  const { datetime, date } = stamps(input.at);
  const scope = `${date}/auto/storage/goog4_request`;
  const path = `/${input.bucket}/${input.key.split('/').map(encodeRfc3986).join('/')}`;
  const params: [string, string][] = [
    ['X-Goog-Algorithm', SIGNING_ALGORITHM],
    ['X-Goog-Credential', `${input.reader}/${scope}`],
    ['X-Goog-Date', datetime],
    ['X-Goog-Expires', String(input.expiresIn)],
    ['X-Goog-SignedHeaders', 'host'],
  ];
  const query = params
    .map(([name, value]) => [encodeRfc3986(name), encodeRfc3986(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
  const canonicalRequest = ['GET', path, query, `host:${GCS_HOST}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = [SIGNING_ALGORITHM, datetime, scope, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
  return { path, query, canonicalRequest, stringToSign };
}

/** Maps an answer's status to our closed codes, never forwarding its text. */
export function fromGcsStatus(status: number): ConnectorError {
  const detail = `Http${status}`;
  if (status === 404) return new ConnectorError('not_found', { detail });
  if (status === 401 || status === 403) return new ConnectorError('access_denied', { detail });
  if (status === 416) return new ConnectorError('invalid_range', { detail });
  return new ConnectorError('upstream_failed', { detail });
}

async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The body is not needed.
  }
}

/** The body, at most `max` bytes: a server that ignores Range must not turn a read into a proxy for the whole object. */
async function boundedBytes(response: Response, max: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    await discard(response);
    throw new ConnectorError('range_too_large');
  }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new ConnectorError('range_too_large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export type GcsStorage = {
  verifyOwnership(connection: GcsConnection): Promise<void>;
  presignGet(connection: GcsConnection, key: string, expiresIn: number): Promise<string>;
  list(connection: GcsConnection, requested: string, limit: number, cursor?: string): Promise<{ objects: { key: string; size: number; lastModified: Date | null }[]; cursor?: string }>;
  head(connection: GcsConnection, key: string): Promise<{ size: number; contentType: string | null; etag: string | null; lastModified: Date | null } | null>;
  readRange(connection: GcsConnection, key: string, range: { start: number; end: number }, max: number): Promise<Uint8Array>;
};

const objectUrl = (bucket: string, key: string) => `${JSON_API}${encodeURIComponent(bucket)}/o/${encodeURIComponent(key)}`;
const sizeOf = (value: unknown) => {
  const size = Number(value);
  return Number.isSafeInteger(size) && size >= 0 ? size : 0;
};
const dateOf = (value: unknown) => {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? new Date(time) : null;
};

export function createGcsStorage({ access, fetch: fetchImpl, now }: { access: GcsAccess; fetch: typeof fetch; now: () => Date }): GcsStorage {
  const verified = new Map<string, number>();

  async function request(url: string, headers: Record<string, string> = {}): Promise<Response> {
    const token = await access.readerToken();
    try {
      return await fetchImpl(url, { headers: { Authorization: `Bearer ${token}`, ...headers }, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch {
      // The message of a network error can carry the URL; it is dropped.
      throw new ConnectorError('upstream_failed', { detail: 'Network' });
    }
  }

  async function json(url: string): Promise<Record<string, unknown>> {
    const response = await request(url);
    if (!response.ok) {
      await discard(response);
      throw fromGcsStatus(response.status);
    }
    try {
      const body: unknown = await response.json();
      if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
    } catch {
      // Falls through.
    }
    throw new ConnectorError('upstream_failed', { detail: 'BadAnswer' });
  }

  const storage: GcsStorage = {
    async verifyOwnership(connection) {
      // Every field, written so that no spelling of one connection's values reads as another's.
      const id = JSON.stringify([connection.id, connection.bucket, connection.prefix, connection.externalId]);
      if ((verified.get(id) ?? 0) > now().getTime()) return;
      const response = await request(`${objectUrl(connection.bucket, ownershipMarkerKey(connection.prefix, connection.externalId))}?fields=name`);
      await discard(response);
      if (response.status === 404) {
        throw new ConnectorError('source_refused', { detail: 'NoOwnershipMarker', note: "The connection's marker file is not in its folder." });
      }
      if (!response.ok) throw fromGcsStatus(response.status);
      verified.set(id, now().getTime() + OWNERSHIP_TTL_MS);
    },

    async presignGet(connection, key, expiresIn) {
      await storage.verifyOwnership(connection);
      const { path, query, stringToSign } = gcsSigningParts({ reader: access.reader, bucket: connection.bucket, key, expiresIn, at: now() });
      const signature = Buffer.from(await access.signBlob(new TextEncoder().encode(stringToSign))).toString('hex');
      return `https://${GCS_HOST}${path}?${query}&X-Goog-Signature=${signature}`;
    },

    async list(connection, requested, limit, cursor) {
      await storage.verifyOwnership(connection);
      const params = new URLSearchParams({ prefix: requested, maxResults: String(limit), fields: 'items(name,size,updated),nextPageToken' });
      if (cursor) params.set('pageToken', cursor);
      const body = await json(`${JSON_API}${encodeURIComponent(connection.bucket)}/o?${params.toString()}`);
      const objects = [];
      for (const item of Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : []) {
        const key = item?.name;
        if (typeof key === 'string' && isAllowedStorageKey(key, [connection.prefix])) objects.push({ key, size: sizeOf(item.size), lastModified: dateOf(item.updated) });
      }
      const next = typeof body.nextPageToken === 'string' && body.nextPageToken !== '' ? body.nextPageToken : undefined;
      return next ? { objects, cursor: next } : { objects };
    },

    async head(connection, key) {
      await storage.verifyOwnership(connection);
      try {
        const body = await json(`${objectUrl(connection.bucket, key)}?fields=size,contentType,etag,updated`);
        return {
          size: sizeOf(body.size),
          contentType: typeof body.contentType === 'string' ? body.contentType : null,
          etag: typeof body.etag === 'string' ? body.etag : null,
          lastModified: dateOf(body.updated),
        };
      } catch (error) {
        if (error instanceof ConnectorError && error.code === 'not_found') return null;
        throw error;
      }
    },

    async readRange(connection, key, range, max) {
      await storage.verifyOwnership(connection);
      if (!isValidStorageKey(key)) throw new ConnectorError('invalid_key');
      const response = await request(`${objectUrl(connection.bucket, key)}?alt=media`, { Range: `bytes=${range.start}-${range.end}` });
      if (response.status !== 200 && response.status !== 206) {
        await discard(response);
        throw fromGcsStatus(response.status);
      }
      return boundedBytes(response, max);
    },
  };
  return storage;
}
