import { describe, expect, it } from 'vitest';
import { parseConnection, type S3Connection } from '../connection';
import { ConnectorError } from '../errors';
import { connection } from './fixtures';

const base = connection();
const reject = (over: Record<string, unknown>) => () => parseConnection({ ...base, ...over });

describe('parseConnection', () => {
  it('accepts a complete connection', () => {
    expect(parseConnection(base)).toEqual(base);
  });

  it('accepts a connection without a role (sso-profile and static-dev do not need one)', () => {
    const bare: Record<string, unknown> = { ...base };
    delete bare.roleArn;
    delete bare.externalId;
    expect(parseConnection(bare)).toEqual(bare);
  });

  it.each([
    ['too short', 'ab'],
    ['too long', 'a'.repeat(64)],
    ['upper case', 'Example-Bucket'],
    ['underscore', 'example_bucket'],
    ['leading dot', '.example-bucket'],
    ['trailing dot', 'example-bucket.'],
    ['leading hyphen', '-example-bucket'],
    ['trailing hyphen', 'example-bucket-'],
    ['adjacent dots', 'example..bucket'],
    ['IP address', '192.168.0.1'],
    ['reserved prefix', 'xn--example'],
    ['access point alias', 'example-s3alias'],
    ['slash', 'example/bucket'],
    ['empty', ''],
  ])('refuses a bucket that is %s', (_name, bucket) => {
    expect(reject({ bucket })).toThrow(ConnectorError);
  });

  it.each(['abc', 'example.bucket-1', 'a'.repeat(63)])('accepts the bucket %s', (bucket) => {
    expect(parseConnection({ ...base, bucket }).bucket).toBe(bucket);
  });

  it.each([
    ['China partition', 'cn-north-1'],
    ['GovCloud', 'us-gov-west-1'],
    ['ISO partition', 'us-iso-east-1'],
    ['no number', 'eu-central'],
    ['upper case', 'EU-CENTRAL-1'],
    ['a URL', 'https://s3.example.com'],
    ['empty', ''],
  ])('refuses a region that is %s', (_name, region) => {
    expect(reject({ region })).toThrow(ConnectorError);
  });

  it.each(['eu-central-1', 'us-east-1', 'ap-southeast-2', 'me-south-1'])('accepts the region %s', (region) => {
    expect((parseConnection({ ...base, region }) as S3Connection).region).toBe(region);
  });

  it('normalises a trailing slash on the prefix', () => {
    expect(parseConnection({ ...base, prefix: 'exports/2026/' }).prefix).toBe('exports/2026');
  });

  it.each([
    ['empty', ''],
    ['only a slash', '/'],
    ['leading slash', '/exports'],
    ['double trailing slash', 'exports//'],
    ['parent segment', 'exports/../other'],
    ['dot segment', './exports'],
    ['encoded dot', 'exports/%2e%2e'],
    ['backslash', 'exports\\2026'],
    ['a scheme', 's3://bucket/exports'],
    ['a query', 'exports?x=1'],
  ])('refuses a prefix that is %s (a whole-bucket connection is not supported)', (_name, prefix) => {
    expect(reject({ prefix })).toThrow(ConnectorError);
  });

  it('requires the prefix', () => {
    const without: Record<string, unknown> = { ...base };
    delete without.prefix;
    expect(() => parseConnection(without)).toThrow(ConnectorError);
  });

  it.each([
    ['another account type', 'arn:aws:iam::123456789012:user/hakemli-reader'],
    ['role name without the hakemli- prefix', 'arn:aws:iam::123456789012:role/reader'],
    ['role under a path', 'arn:aws:iam::123456789012:role/team/hakemli-reader'],
    ['short account id', 'arn:aws:iam::12345:role/hakemli-reader'],
    ['wildcard account', 'arn:aws:iam::*:role/hakemli-reader'],
    ['China partition', 'arn:aws-cn:iam::123456789012:role/hakemli-reader'],
    ['role name too long', `arn:aws:iam::123456789012:role/hakemli-${'a'.repeat(57)}`],
  ])('refuses a roleArn that is %s', (_name, roleArn) => {
    expect(reject({ roleArn })).toThrow(ConnectorError);
  });

  it('accepts a role with a suffix', () => {
    expect((parseConnection({ ...base, roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader-team_a' }) as S3Connection).roleArn).toContain('team_a');
  });

  it.each([
    ['too short', 'short-id-123456'],
    ['too long', 'a'.repeat(129)],
    ['a space', 'external id with spaces!'],
    ['a quote', "external-id-with-'quote-1234"],
  ])('refuses an externalId that is %s', (_name, externalId) => {
    expect(reject({ externalId })).toThrow(ConnectorError);
  });

  it('refuses a custom endpoint and any other unknown field', () => {
    expect(reject({ endpoint: 'https://s3.example.com' })).toThrow(ConnectorError);
    expect(reject({ forcePathStyle: true })).toThrow(ConnectorError);
  });

  it('names the failing field but never echoes the value', () => {
    try {
      parseConnection({ ...base, externalId: 'x y z secret value that is wrong' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConnectorError);
      expect((error as ConnectorError).code).toBe('invalid_connection');
      expect((error as ConnectorError).message).toContain('externalId');
      expect((error as ConnectorError).message).not.toContain('secret value');
    }
  });
});

describe('agreement with the rules in core', () => {
  // The console checks a form with core's predicates and the database with its own; the connector must not disagree.
  it('decides every case the same way as core', async () => {
    const { isValidBucketName, isValidRegion, isValidRoleArn, isValidPrefix } = await import('@hakemli/core');
    const { bucketSchema, regionSchema, roleArnSchema, prefixSchema } = await import('../connection');
    const buckets = ['example-bucket', 'abc', 'ab', 'Example', 'a..b', '192.168.1.1', 'xn--x', 'x--x-s3', 'a'.repeat(63), 'a'.repeat(64), '-x', 'x-'];
    const regions = ['eu-central-1', 'cn-north-1', 'us-gov-west-1', 'eu-central', 'ap-southeast-5'];
    const roles = ['arn:aws:iam::123456789012:role/hakemli-reader', 'arn:aws:iam::123456789012:role/admin', 'arn:aws:iam::123456789012:role/a/hakemli-x'];
    const prefixes = ['exports/2026', 'exports/2026/', '', '/x', 'a/../b', 'https://x'];
    for (const value of buckets) expect(bucketSchema.safeParse(value).success).toBe(isValidBucketName(value));
    for (const value of regions) expect(regionSchema.safeParse(value).success).toBe(isValidRegion(value));
    for (const value of roles) expect(roleArnSchema.safeParse(value).success).toBe(isValidRoleArn(value));
    for (const value of prefixes) expect(prefixSchema.safeParse(value).success).toBe(isValidPrefix(value));
  });
});

describe('parseConnection for Google Cloud Storage', () => {
  const gcs = { provider: 'gcs', id: 'conn-gcs', bucket: 'example_renders', prefix: 'exports/2026/', externalId: 'hk_0123456789abcdef0123456789abcdef' };

  it('accepts a bucket, a folder and the external id, with Google\'s names', () => {
    expect(parseConnection(gcs)).toEqual({ ...gcs, prefix: 'exports/2026' });
  });

  it.each([
    ['a region', { region: 'eu-central-1' }],
    ['a role', { roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' }],
    ['an endpoint', { endpoint: 'https://storage.example.com' }],
    ['no external id', { externalId: undefined }],
    ['a name Google reserves', { bucket: 'goog-renders' }],
    ['a whole bucket', { prefix: '' }],
  ])('refuses %s', (_name, over) => {
    expect(() => parseConnection({ ...gcs, ...over })).toThrow(ConnectorError);
  });

  it('keeps S3\'s rules when no provider is given', () => {
    expect(() => parseConnection({ ...base, bucket: 'example_renders' })).toThrow(ConnectorError);
    expect(() => parseConnection({ ...base, provider: 'azure' })).toThrow(ConnectorError);
  });
});

