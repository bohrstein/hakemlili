// Shared builders for the connector tests. Neutral values only; the "secrets" are fake and exist to be searched for.
import { expect } from 'vitest';
import type { S3Connection } from '../connection';
import type { CredentialSource, Credentials } from '../credentials';
import { ConnectorError } from '../errors';

export const SECRET = 'fakeSecretAccessKey/ABCDEFGHIJKLMNOPQRSTUVWXYZ0123';
export const ACCESS_KEY = 'AKIAEXAMPLEFAKE12345';
export const SESSION_TOKEN = 'fakeSessionTokenQWERTYUIOPASDFGHJKL';
export const OIDC_TOKEN = 'fake.oidc.token-value-for-tests';
export const EXTERNAL_ID = 'external-id-for-tests-0123456789';
export const BROKER_ARN = 'arn:aws:iam::123456789012:role/hakemli-broker';
export const CUSTOMER_ARN = 'arn:aws:iam::123456789012:role/hakemli-reader';

export const connection = (over: Partial<S3Connection> = {}): S3Connection => ({
  id: 'conn-1',
  bucket: 'example-bucket',
  region: 'eu-central-1',
  prefix: 'exports/2026',
  roleArn: CUSTOMER_ARN,
  externalId: EXTERNAL_ID,
  ...over,
});

export const staticCredentials = (): Credentials => ({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET });

export const temporaryCredentials = (expiresAt: Date): Credentials => ({
  accessKeyId: ACCESS_KEY,
  secretAccessKey: SECRET,
  sessionToken: SESSION_TOKEN,
  expiresAt,
});

export const sourceOf = (credentials: Credentials): CredentialSource => ({
  kind: 'static-dev',
  credentialsFor: async () => credentials,
});

const FORBIDDEN = [SECRET, SESSION_TOKEN, OIDC_TOKEN, EXTERNAL_ID, 'X-Amz-Signature', 'X-Amz-Credential'];

/** A ConnectorError whose text, string form and JSON form contain none of the secrets in play. */
export function expectClean(error: unknown): asserts error is ConnectorError {
  expect(error).toBeInstanceOf(ConnectorError);
  const err = error as ConnectorError;
  for (const text of [String(err), err.message, JSON.stringify(err), String(err.stack ?? '').split('\n')[0] ?? '']) {
    for (const forbidden of FORBIDDEN) expect(text).not.toContain(forbidden);
  }
  expect((err as { cause?: unknown }).cause).toBeUndefined();
}

export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
}

export const fixedNow = (iso = '2026-11-15T12:00:00.000Z') => {
  let t = new Date(iso).getTime();
  return { now: () => new Date(t), advance: (seconds: number) => void (t += seconds * 1000), at: (seconds: number) => new Date(t + seconds * 1000) };
};
