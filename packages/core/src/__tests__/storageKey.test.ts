import { describe, expect, it } from 'vitest';
import { MAX_STORAGE_KEY_LENGTH, isAllowedStorageKey, isUnderPrefix, isValidStorageKey, parseStoragePath } from '../storageKey';

const PREFIXES = ['runs/', 'library/'];

describe('parity: review desk and eval-share', () => {
  it('accepts run media and library pictures under the allowed prefixes', () => {
    expect(isAllowedStorageKey('runs/a/clip-1.mp4', PREFIXES)).toBe(true);
    expect(isAllowedStorageKey('library/people/person-1/image-abc.jpg', PREFIXES)).toBe(true);
  });

  it('refuses anything outside them, traversal and odd characters', () => {
    expect(isAllowedStorageKey('plans/a/plan.jsonl', PREFIXES)).toBe(false);
    expect(isAllowedStorageKey('runs/../plans/x.jsonl', PREFIXES)).toBe(false);
    expect(isAllowedStorageKey('runs//x.mp4', PREFIXES)).toBe(false);
    expect(isAllowedStorageKey('/runs/x.mp4', PREFIXES)).toBe(false);
    expect(isAllowedStorageKey('runs/x.mp4?x=1', PREFIXES)).toBe(false);
    expect(isAllowedStorageKey(null, PREFIXES)).toBe(false);
  });
});

describe('a valid storage key', () => {
  it('is a plain relative path', () => {
    expect(isValidStorageKey('runs/a/clip-1.mp4')).toBe(true);
    expect(isValidStorageKey('single.txt')).toBe(true);
    expect(isValidStorageKey('runs/a b/clip (1).mp4')).toBe(true);
  });

  it('refuses empty, missing and non-string values', () => {
    expect(isValidStorageKey('')).toBe(false);
    expect(isValidStorageKey(undefined)).toBe(false);
    expect(isValidStorageKey(null)).toBe(false);
    expect(isValidStorageKey(42 as unknown as string)).toBe(false);
  });

  it('refuses a ".." or "." segment anywhere', () => {
    for (const key of ['..', '../a', 'a/..', 'a/../b', 'a/./b', './a']) expect(isValidStorageKey(key)).toBe(false);
    expect(isValidStorageKey('a/..b/c')).toBe(true);
    expect(isValidStorageKey('a/b..c')).toBe(true);
  });

  it('refuses a leading slash, a trailing slash and empty segments', () => {
    expect(isValidStorageKey('/a')).toBe(false);
    expect(isValidStorageKey('a/')).toBe(false);
    expect(isValidStorageKey('a//b')).toBe(false);
  });

  it('refuses a URL scheme', () => {
    for (const key of ['https://example.com/a', 'file:///etc/passwd', 's3://bucket/a', 'javascript:alert(1)', 'data:text/plain,hi']) {
      expect(isValidStorageKey(key)).toBe(false);
    }
    expect(isValidStorageKey('runs/a:b/c')).toBe(true);
  });

  it('refuses backslashes', () => {
    expect(isValidStorageKey('runs\\a')).toBe(false);
    expect(isValidStorageKey('runs/..\\a')).toBe(false);
  });

  it('refuses control characters', () => {
    for (const key of ['runs/a\u0000b', 'runs/a\nb', 'runs/a\tb', 'runs/a\u007fb', 'runs/a\rb']) expect(isValidStorageKey(key)).toBe(false);
  });

  it('refuses query and fragment delimiters', () => {
    expect(isValidStorageKey('runs/a?b')).toBe(false);
    expect(isValidStorageKey('runs/a#b')).toBe(false);
  });

  it('refuses percent-encoded dots and slashes that a later decode would turn into a traversal', () => {
    for (const key of ['runs/%2e%2e/x', 'runs/%2E%2E/x', 'runs%2fx', 'runs%5cx']) expect(isValidStorageKey(key)).toBe(false);
    expect(isValidStorageKey('runs/100%25/x')).toBe(true);
  });

  it('has a length limit', () => {
    expect(isValidStorageKey('a'.repeat(MAX_STORAGE_KEY_LENGTH))).toBe(true);
    expect(isValidStorageKey('a'.repeat(MAX_STORAGE_KEY_LENGTH + 1))).toBe(false);
  });
});

describe('a key under a prefix', () => {
  it('starts with one of the prefixes', () => {
    expect(isUnderPrefix('runs/a.mp4', ['runs/'])).toBe(true);
    expect(isUnderPrefix('library/a.jpg', ['runs/', 'library/'])).toBe(true);
    expect(isUnderPrefix('plans/a', ['runs/', 'library/'])).toBe(false);
  });

  it('matches at a segment boundary even when the prefix is given without a trailing slash', () => {
    expect(isUnderPrefix('runs/a.mp4', ['runs'])).toBe(true);
    expect(isUnderPrefix('runs-old/a.mp4', ['runs'])).toBe(false);
  });

  it('allows nothing when there are no prefixes or the prefix is empty', () => {
    expect(isUnderPrefix('runs/a.mp4', [])).toBe(false);
    expect(isUnderPrefix('runs/a.mp4', [''])).toBe(false);
  });

  it('does not count the bare prefix itself as an object', () => {
    expect(isUnderPrefix('runs/', ['runs/'])).toBe(false);
  });

  it('takes its prefixes as an argument, so each connection can differ', () => {
    expect(isAllowedStorageKey('exports/a.csv', ['exports/'])).toBe(true);
    expect(isAllowedStorageKey('exports/a.csv', PREFIXES)).toBe(false);
  });

  it('is only allowed when the key is valid as well', () => {
    expect(isAllowedStorageKey('runs/../library/a', ['runs/', 'library/'])).toBe(false);
    expect(isAllowedStorageKey('runs/a\u0000', PREFIXES)).toBe(false);
  });
});

describe('parseStoragePath', () => {
  it('reads a path relative to the dataset\'s connection, or a full address in an S3 or Cloud Storage bucket', () => {
    expect(parseStoragePath('runs/a/1.mp4')).toEqual({ kind: 'relative', key: 'runs/a/1.mp4' });
    expect(parseStoragePath('s3://example-bucket/exports/a/1.mp4')).toEqual({ kind: 'address', provider: 's3', bucket: 'example-bucket', key: 'exports/a/1.mp4' });
    expect(parseStoragePath('gs://example_bucket.v2/out/1.png')).toEqual({ kind: 'address', provider: 'gcs', bucket: 'example_bucket.v2', key: 'out/1.png' });
  });

  it('refuses an address with a bad bucket or key, another scheme, or a bad relative path', () => {
    for (const path of ['s3://Bad/x.mp4', 's3://example-bucket/', 's3://example-bucket/../x.mp4', 's3:///x.mp4', 'gs://a/x', 's3://a..b/x', 'https://example.com/x.mp4', 'az://acct/x', '/abs/x.mp4', '', null]) {
      expect(parseStoragePath(path)).toBeNull();
    }
  });
});

