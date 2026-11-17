import { describe, expect, it } from 'vitest';
import { connectionInput, connectorFromEnv } from '../connectorFromEnv';
import { ConnectorError } from '../errors';
import { ACCESS_KEY, SECRET } from './fixtures';

const READER = 'hakemli-reader@hakemli-test.iam.gserviceaccount.com';
const s3 = { HAKEMLI_BUCKET_SOURCE: 'static-dev', HAKEMLI_AWS_ACCESS_KEY_ID: ACCESS_KEY, HAKEMLI_AWS_SECRET_ACCESS_KEY: SECRET, HAKEMLI_STATIC_DEV_CONNECTIONS: 'conn-1' };
const gcs = { HAKEMLI_GCS_SOURCE: 'adc', HAKEMLI_GCS_READER: READER };

describe('connectorFromEnv', () => {
  it('builds a connector from S3\'s source, Google Cloud Storage\'s, or both', () => {
    for (const env of [s3, gcs, { ...s3, ...gcs }]) expect(typeof connectorFromEnv(env).presignGet).toBe('function');
  });

  it('refuses neither, and a set variable that is wrong', () => {
    expect(() => connectorFromEnv({})).toThrow(ConnectorError);
    expect(() => connectorFromEnv({ ...gcs, HAKEMLI_BUCKET_SOURCE: 'nope' })).toThrow(/HAKEMLI_BUCKET_SOURCE/);
    expect(() => connectorFromEnv({ ...s3, HAKEMLI_GCS_SOURCE: 'nope' })).toThrow(/HAKEMLI_GCS_SOURCE/);
  });
});

describe('connectionInput', () => {
  const stored = { id: 'c1', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null, externalId: 'hk_0123456789abcdef0123456789abcdef' };

  it('gives S3 its region, and its role only when there is one', () => {
    expect(connectionInput(stored)).toEqual({ id: 'c1', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', externalId: stored.externalId });
    expect(connectionInput({ ...stored, provider: 's3', roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' })).toMatchObject({ roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' });
  });

  it('gives Google Cloud Storage neither a region nor a role, whatever was stored', () => {
    expect(connectionInput({ ...stored, provider: 'gcs', bucket: 'example_renders', region: 'eu-central-1', roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' })).toEqual({
      provider: 'gcs',
      id: 'c1',
      bucket: 'example_renders',
      prefix: 'exports',
      externalId: stored.externalId,
    });
  });
});
