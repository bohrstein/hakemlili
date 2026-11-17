/**
 * Keys of objects in a customer's bucket. A key arrives from a URL or a database row and ends up in a signing call, so it
 * is checked twice: it is a plain relative key (`isValidStorageKey`), and it lies under a prefix the connection allows
 * (`isUnderPrefix`). `isAllowedStorageKey` is both.
 */
export const MAX_STORAGE_KEY_LENGTH = 1024;

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
/** Percent-encoded dot, slash or backslash: a way to smuggle a traversal past a check that runs before decoding. */
const ENCODED_PATH = /%(2e|2f|5c)/i;

export function isValidStorageKey(key: string | null | undefined): key is string {
  if (typeof key !== 'string' || key.length === 0 || key.length > MAX_STORAGE_KEY_LENGTH) return false;
  if (key.startsWith('/') || key.includes('\\') || CONTROL.test(key)) return false;
  if (SCHEME.test(key) || ENCODED_PATH.test(key)) return false;
  if (key.includes('?') || key.includes('#')) return false;
  return !key.split('/').some((part) => part === '..' || part === '.' || part === '');
}

/** The key starts with one of the prefixes, at a segment boundary. No prefixes: nothing is allowed. */
export function isUnderPrefix(key: string, prefixes: readonly string[]): boolean {
  return prefixes.some((raw) => {
    if (!raw) return false;
    const prefix = raw.endsWith('/') ? raw : `${raw}/`;
    return key.startsWith(prefix) && key.length > prefix.length;
  });
}

export function isAllowedStorageKey(key: string | null | undefined, prefixes: readonly string[]): key is string {
  return isValidStorageKey(key) && isUnderPrefix(key, prefixes);
}

export type StorageProvider = 's3' | 'gcs';

/**
 * Where a manifest's path points: relative to the dataset's own connection, or a full address in a bucket
 * (`s3://bucket/key`, `gs://bucket/key`) that one of the organization's connections must cover (D-040). The database
 * resolves the address to a connection; here it is only read and checked.
 */
export type StorageLocation = { kind: 'relative'; key: string } | { kind: 'address'; provider: StorageProvider; bucket: string; key: string };

const ADDRESS = /^(s3|gs):\/\/([^/]*)\/(.*)$/;
// S3's and Cloud Storage's naming rules, loosely: lowercase letters, digits, dots, dashes (and underscores for GCS).
const BUCKET = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;

export function parseStoragePath(path: string | null | undefined): StorageLocation | null {
  if (typeof path !== 'string') return null;
  const address = ADDRESS.exec(path);
  if (address) {
    const [, scheme, bucket = '', key = ''] = address;
    if (!BUCKET.test(bucket) || bucket.includes('..') || !isValidStorageKey(key)) return null;
    return { kind: 'address', provider: scheme === 'gs' ? 'gcs' : 's3', bucket, key };
  }
  return isValidStorageKey(path) ? { kind: 'relative', key: path } : null;
}

