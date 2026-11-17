/**
 * The connection check (docs/architecture/bucket-access.md, Connection check): runs the checks in order, stops at the
 * first failure and reports it by name. `reason` is one plain English sentence for developers and logs; it may name an
 * origin or a permission, never a URL or a secret. The UI maps `code` to its own catalog text.
 */
import { GCS_HOST } from '@hakemli/core';
import { isGcs, type Connection, type GcsConnection } from './connection';
import type { CredentialSource } from './credentials';
import { ConnectorError } from './errors';
import type { Connector } from './connector';

export type CheckName = 'credentials' | 'ownership' | 'list' | 'get_object' | 'signed_link' | 'cors' | 'content_type' | 'range';
export type FailureCode =
  | 'trust_or_external_id'
  | 'credentials_unavailable'
  | 'ownership_missing'
  | 'wrong_region'
  | 'list_denied'
  | 'prefix_empty'
  | 'get_denied'
  | 'link_blocked'
  | 'cors_missing'
  | 'content_type_wrong'
  | 'range_unsupported'
  | 'upstream_failed'
  | 'not_configured';

export type CheckResult =
  | { ok: true; sampleKey: string; passed: CheckName[]; skipped: CheckName[] }
  | { ok: false; failed: CheckName; code: FailureCode; reason: string; passed: CheckName[] };

export type CheckOptions = { origins: readonly string[] };

type Deps = {
  /** S3's credentials; null when this server has none. */
  source: CredentialSource | null;
  /** Google Cloud Storage's reader; null or absent when this server has none. */
  gcs?: { readerToken(): Promise<string>; verifyOwnership(connection: GcsConnection): Promise<void> } | null;
  connector: Pick<Connector, 'list' | 'readRange' | 'presignGet'>;
  fetch: typeof fetch;
};

const MEDIA_EXTENSIONS = new Set([
  'mp4', 'webm', 'mov', 'm4v', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'mp3', 'wav', 'm4a', 'ogg', 'flac', 'txt', 'json',
]);
const MEDIA_TYPES = ['video/', 'image/', 'audio/', 'text/', 'application/json'];
const FIRST_BYTES = 1024;
const SAMPLE_LINK_SECONDS = 300;
const FETCH_TIMEOUT_MS = 10_000;

const hasMediaExtension = (key: string): boolean => {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && MEDIA_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
};

/** Defence in depth: a signed URL is only ever fetched when it is an https address of the connection's cloud. */
export function assertStorageUrl(url: string, provider: 's3' | 'gcs' = 's3'): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConnectorError('unsafe_url');
  }
  const host = provider === 'gcs' ? parsed.hostname === GCS_HOST : parsed.hostname.endsWith('.amazonaws.com');
  if (parsed.protocol !== 'https:' || !host || parsed.port !== '') throw new ConnectorError('unsafe_url');
}

/** S3's rule, kept by its name. */
export const assertAwsUrl = (url: string): void => assertStorageUrl(url, 's3');

async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The body is not needed; a failed cancel changes nothing.
  }
}

export async function runConnectionCheck(deps: Deps, connection: Connection, options: CheckOptions): Promise<CheckResult> {
  const passed: CheckName[] = [];
  const skipped: CheckName[] = [];
  const fail = (failed: CheckName, code: FailureCode, reason: string): CheckResult => ({ ok: false, failed, code, reason, passed });

  for (const origin of options.origins) {
    let canonical = '';
    try {
      canonical = new URL(origin).origin;
    } catch {
      // Falls through to the error below.
    }
    if (canonical !== origin) throw new ConnectorError('invalid_options', { note: 'Each origin must be a bare origin such as https://app.example.com.' });
  }

  const gcs = isGcs(connection);

  // 1. credentials
  try {
    if (gcs) {
      if (!deps.gcs) throw new ConnectorError('credentials_failed', { detail: 'NotConfigured' });
      await deps.gcs.readerToken();
    } else {
      if (!deps.source) throw new ConnectorError('credentials_failed', { detail: 'NotConfigured' });
      await deps.source.credentialsFor(connection, { validForSeconds: SAMPLE_LINK_SECONDS });
    }
  } catch (error) {
    if (error instanceof ConnectorError && error.detail === 'NotConfigured') {
      return fail('credentials', 'not_configured', 'This server has no credential source for the connection\'s cloud.');
    }
    if (error instanceof ConnectorError && error.code === 'credentials_failed' && error.detail === 'CustomerRoleDenied') {
      return fail('credentials', 'trust_or_external_id', "The customer's role could not be assumed: its trust policy or the external id is wrong.");
    }
    return fail('credentials', 'credentials_unavailable', 'Credentials for this connection could not be obtained from the credential source.');
  }
  passed.push('credentials');

  // 1b. ownership (Google Cloud Storage): the folder holds this connection's marker file.
  if (gcs && deps.gcs) {
    try {
      await deps.gcs.verifyOwnership(connection);
    } catch (error) {
      if (error instanceof ConnectorError && error.code === 'source_refused') {
        return fail('ownership', 'ownership_missing', "The connection's marker file is not in its folder, so nothing ties the bucket to this connection.");
      }
      if (error instanceof ConnectorError && error.code === 'access_denied') {
        return fail('ownership', 'get_denied', 'Reading the marker file was denied: our reader account may not read objects of this bucket.');
      }
      return fail('ownership', 'upstream_failed', 'Reading the marker file failed because the storage service did not answer as expected.');
    }
    passed.push('ownership');
  }

  // 2. list
  let listed;
  try {
    listed = await deps.connector.list(connection, { limit: 100 });
  } catch (error) {
    if (error instanceof ConnectorError && error.code === 'wrong_region') {
      return fail('list', 'wrong_region', 'The bucket is in another region than the one saved with the connection.');
    }
    if (error instanceof ConnectorError && error.code === 'access_denied') {
      return fail('list', 'list_denied', gcs ? 'Listing objects was denied: our reader account lacks storage.objects.list on the bucket.' : 'Listing keys was denied: s3:ListBucket is missing for the prefix, or the prefix is wrong.');
    }
    return fail('list', 'upstream_failed', 'Listing keys failed because the storage service did not answer as expected.');
  }
  const nonEmpty = listed.objects.filter((object) => object.size > 0);
  const sample = nonEmpty.find((object) => hasMediaExtension(object.key)) ?? nonEmpty[0];
  if (!sample) return fail('list', 'prefix_empty', 'No non-empty object was found under the prefix, so there is nothing to check.');
  passed.push('list');
  const sampleIsMedia = hasMediaExtension(sample.key);

  // 3. get_object
  try {
    await deps.connector.readRange(connection, sample.key, { start: 0, end: Math.min(sample.size, FIRST_BYTES) - 1 });
  } catch (error) {
    if (error instanceof ConnectorError && error.code === 'access_denied') {
      return fail('get_object', 'get_denied', gcs ? 'Reading an object was denied: our reader account lacks storage.objects.get (or an encryption key blocks it).' : 'Reading an object was denied: s3:GetObject is missing for the prefix (or a KMS key blocks it).');
    }
    return fail('get_object', 'upstream_failed', 'Reading the first bytes of an object failed because the storage service did not answer as expected.');
  }
  passed.push('get_object');

  // 4. signed_link (also the source of the content_type and range answers)
  let response: Response;
  let url: string;
  try {
    url = await deps.connector.presignGet(connection, sample.key, { expiresIn: SAMPLE_LINK_SECONDS });
    assertStorageUrl(url, gcs ? 'gcs' : 's3');
    response = await deps.fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' }, redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    // The message of a network error can contain the URL, so it is dropped.
    return fail('signed_link', 'link_blocked', 'The signed link could not be fetched.');
  }
  await discard(response);
  if (response.status !== 200 && response.status !== 206) {
    return fail('signed_link', 'link_blocked', `The signed link was refused with status ${response.status}: a bucket policy, a network rule or encryption blocks it.`);
  }
  passed.push('signed_link');

  // 5. cors
  if (options.origins.length === 0) {
    skipped.push('cors');
  } else {
    for (const origin of options.origins) {
      let preflight: Response;
      try {
        preflight = await deps.fetch(url, {
          method: 'OPTIONS',
          headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range' },
          redirect: 'manual',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
      } catch {
        return fail('cors', 'cors_missing', `The CORS preflight from ${origin} could not be completed.`);
      }
      await discard(preflight);
      const allowed = preflight.headers.get('access-control-allow-origin');
      if (preflight.status < 200 || preflight.status > 299 || (allowed !== origin && allowed !== '*')) {
        return fail('cors', 'cors_missing', `The bucket's CORS rule does not allow GET with a Range header from ${origin}.`);
      }
    }
    passed.push('cors');
  }

  // 6. content_type
  if (!sampleIsMedia) {
    skipped.push('content_type');
  } else {
    const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!MEDIA_TYPES.some((prefix) => type.startsWith(prefix))) {
      return fail('content_type', 'content_type_wrong', 'The object is served with a missing or generic Content-Type instead of a media type.');
    }
    passed.push('content_type');
  }

  // 7. range
  if (response.status !== 206 || !response.headers.get('content-range')) {
    return fail('range', 'range_unsupported', 'A range request did not return 206 with a Content-Range header.');
  }
  passed.push('range');

  return { ok: true, sampleKey: sample.key, passed, skipped };
}
