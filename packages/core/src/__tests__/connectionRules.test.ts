import { describe, expect, it } from 'vitest';
import { COMMON_REGIONS, CONNECTION_CHECKS, connectionChecks, folderAddress, isValidBucketName, isValidPrefix, isValidRegion, isValidRoleArn, normalisePrefix, ownershipMarkerKey } from '../connectionRules';

describe('isValidBucketName', () => {
  it.each(['example-bucket', 'abc', 'a.b.c', 'my-bucket-2026', 'a'.repeat(63)])('accepts %s', (name) => {
    expect(isValidBucketName(name)).toBe(true);
  });

  it.each(['ab', 'a'.repeat(64), 'Example', 'under_score', '-start', 'end-', '.start', 'a..b', '192.168.1.1', 'xn--punycode', 'sthree-x', 'amzn-s3-demo-x', 'x-s3alias', 'x--ol-s3', 'x--x-s3', 'has space'])(
    'refuses %s',
    (name) => {
      expect(isValidBucketName(name)).toBe(false);
    },
  );
});

describe('isValidBucketName for Google Cloud Storage', () => {
  it.each(['example-bucket', 'under_score', 'a.b.c', 'renders_2026', 'a'.repeat(63)])('accepts %s', (name) => {
    expect(isValidBucketName(name, 'gcs')).toBe(true);
  });

  it.each(['ab', 'a'.repeat(64), 'Example', '-start', 'end_', '_start', 'a..b', '192.168.1.1', 'goog-media', 'my-google-bucket', 'my-g00gle-bucket', 'has space'])('refuses %s', (name) => {
    expect(isValidBucketName(name, 'gcs')).toBe(false);
  });

  it('keeps S3\'s rules for S3, where an underscore is not allowed', () => {
    expect(isValidBucketName('under_score', 's3')).toBe(false);
    expect(isValidBucketName('xn--punycode', 'gcs')).toBe(true);
  });
});

describe('the steps of the check', () => {
  it('runs the ownership step for Google Cloud Storage only, right after credentials', () => {
    expect(connectionChecks('gcs')).toEqual(CONNECTION_CHECKS);
    expect(connectionChecks('gcs').slice(0, 2)).toEqual(['credentials', 'ownership']);
    expect(connectionChecks('s3')).toEqual(['credentials', 'list', 'get_object', 'signed_link', 'cors', 'content_type', 'range']);
  });

  it('writes a folder as a manifest\'s full address names it', () => {
    expect(folderAddress({ provider: 'gcs', bucket: 'example_renders', prefix: 'renders/v1' })).toBe('gs://example_renders/renders/v1');
    expect(folderAddress({ bucket: 'example-bucket', prefix: 'exports' })).toBe('s3://example-bucket/exports');
  });

  it('names the marker after the external id, inside the folder', () => {
    expect(ownershipMarkerKey('exports/videos', 'hk_0123456789abcdef')).toBe('exports/videos/.hakemli-hk_0123456789abcdef');
  });
});

describe('isValidRegion', () => {
  it('accepts every region the console offers, and other standard ones', () => {
    for (const region of [...COMMON_REGIONS, 'ap-southeast-5', 'af-south-1']) expect(isValidRegion(region)).toBe(true);
  });

  it('refuses other partitions and anything not shaped like a region', () => {
    for (const region of ['cn-north-1', 'us-gov-west-1', 'eu-central', 'EU-CENTRAL-1', 'eu-central-1 ', '']) expect(isValidRegion(region)).toBe(false);
  });
});

describe('isValidRoleArn', () => {
  it('accepts a role whose name starts with hakemli-', () => {
    expect(isValidRoleArn('arn:aws:iam::123456789012:role/hakemli-reader')).toBe(true);
    expect(isValidRoleArn('arn:aws:iam::123456789012:role/hakemli-reader-videos')).toBe(true);
  });

  it('refuses any other role, a role path, or another kind of ARN', () => {
    for (const arn of ['arn:aws:iam::123456789012:role/admin', 'arn:aws:iam::123456789012:role/team/hakemli-reader', 'arn:aws:iam::12345:role/hakemli-x', 'arn:aws:s3:::example-bucket', '']) {
      expect(isValidRoleArn(arn)).toBe(false);
    }
  });
});

describe('prefix', () => {
  it('is stored trimmed and without a trailing slash', () => {
    expect(normalisePrefix(' exports/2026/ ')).toBe('exports/2026');
    expect(normalisePrefix('exports//')).toBe('exports');
  });

  it('is required and relative', () => {
    expect(isValidPrefix('exports/2026/')).toBe(true);
    for (const prefix of ['', '/', ' ', '/exports', 'a/../b', 'https://x']) expect(isValidPrefix(prefix)).toBe(false);
  });
});
