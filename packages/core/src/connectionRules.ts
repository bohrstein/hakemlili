/**
 * What a bucket connection may look like, as plain predicates: the console checks a form with them before it asks the
 * database, which checks again with the same rules (packages/db/migrations/0003_connections.sql), and the connector
 * checks a third time before it signs (packages/connectors/src/connection.ts). Rules: docs/architecture/bucket-access.md.
 */
import { isValidStorageKey, type StorageProvider } from './storageKey';

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** The clouds a connection may be in (D-040): Amazon S3 and Google Cloud Storage. */
export const STORAGE_PROVIDERS = ['s3', 'gcs'] as const satisfies readonly StorageProvider[];

/** The one host a Google Cloud Storage file is read from: signed links are path-style, `https://storage.googleapis.com/<bucket>/<key>`. */
export const GCS_HOST = 'storage.googleapis.com';

/**
 * A bucket's name by its cloud's rules. S3: 3 to 63 lowercase letters, digits, dots and hyphens, not an address, not a
 * reserved pattern. Google Cloud Storage: the same with underscores too, not starting with `goog` and without `google`
 * (names with dots may be longer there; we take 63 at most).
 */
export function isValidBucketName(name: string, provider: StorageProvider = 's3'): boolean {
  if (provider === 'gcs') {
    return /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(name) && !name.includes('..') && !IPV4.test(name) && !name.startsWith('goog') && !/g[o0][o0]gle/.test(name);
  }
  return (
    /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name) &&
    !name.includes('..') &&
    !IPV4.test(name) &&
    !/^(xn--|sthree-|amzn-s3-demo-)/.test(name) &&
    !/(-s3alias|--ol-s3|--x-s3)$/.test(name)
  );
}

/** A region of the standard AWS partition, shaped like eu-central-1. */
export function isValidRegion(region: string): boolean {
  return /^(us|eu|ap|sa|ca|me|af|il|mx)-[a-z]+-\d{1,2}$/.test(region);
}

/** A customer's role, whose name starts with hakemli- so our broker may assume roles of that name only. */
export function isValidRoleArn(arn: string): boolean {
  return /^arn:aws:iam::\d{12}:role\/hakemli-[A-Za-z0-9+=,.@_-]{1,56}$/.test(arn);
}

/** The folder of a connection as it is stored: trimmed, without a trailing slash. */
export function normalisePrefix(prefix: string): string {
  return prefix.trim().replace(/\/+$/, '');
}

/** Required and relative: a whole-bucket connection is not offered. */
export function isValidPrefix(prefix: string): boolean {
  return isValidStorageKey(normalisePrefix(prefix));
}

/** Regions offered in the console, nearest first. Any standard region is accepted; these are the likely ones. */
export const COMMON_REGIONS = [
  'eu-central-1',
  'eu-west-1',
  'eu-west-2',
  'eu-west-3',
  'eu-north-1',
  'eu-south-1',
  'eu-central-2',
  'me-central-1',
  'il-central-1',
  'us-east-1',
  'us-east-2',
  'us-west-1',
  'us-west-2',
  'ca-central-1',
  'ap-south-1',
  'ap-northeast-1',
  'ap-southeast-1',
  'sa-east-1',
] as const;

/**
 * Every step of the connection check, in the order they run (packages/connectors/src/check.ts). `ownership` is Google
 * Cloud Storage's: the bucket holds the connection's marker file, which only someone who writes to it could put there.
 */
export const CONNECTION_CHECKS = ['credentials', 'ownership', 'list', 'get_object', 'signed_link', 'cors', 'content_type', 'range'] as const;
export type ConnectionCheckName = (typeof CONNECTION_CHECKS)[number];

/** A connection's folder as a manifest names it in a full address (D-040): `s3://bucket/folder` or `gs://bucket/folder`. */
export function folderAddress(connection: { provider?: StorageProvider; bucket: string; prefix: string }): string {
  return `${connection.provider === 'gcs' ? 'gs' : 's3'}://${connection.bucket}/${connection.prefix}`;
}

/** The steps a connection of this cloud goes through, in order. */
export function connectionChecks(provider: StorageProvider): readonly ConnectionCheckName[] {
  return provider === 'gcs' ? CONNECTION_CHECKS : CONNECTION_CHECKS.filter((step) => step !== 'ownership');
}

/**
 * The marker file that proves a Google Cloud Storage connection is the bucket owner's: an empty object named after the
 * connection's external id, in its folder. Our reader account can read many companies' buckets; the marker is what ties
 * one bucket folder to one connection, as the external id does for a customer's AWS role (D-041).
 */
export function ownershipMarkerKey(prefix: string, externalId: string): string {
  return `${prefix}/.hakemli-${externalId}`;
}

/**
 * Why a check failed: the connector's reasons, and `not_configured` when this server has no credential source at all.
 * The console shows a sentence for each from its catalog.
 */
export const CHECK_FAILURES = [
  'trust_or_external_id',
  'credentials_unavailable',
  'ownership_missing',
  'wrong_region',
  'list_denied',
  'prefix_empty',
  'get_denied',
  'link_blocked',
  'cors_missing',
  'content_type_wrong',
  'range_unsupported',
  'upstream_failed',
  'not_configured',
] as const;
export type CheckFailure = (typeof CHECK_FAILURES)[number];

