import { describe, expect, it } from 'vitest';
import { ConnectorError } from '../errors';
import { sourceFromEnv } from '../sourceFromEnv';
import { ACCESS_KEY, BROKER_ARN, connection, expectClean, rejection, SECRET } from './fixtures';

const oidc = { HAKEMLI_BUCKET_SOURCE: 'oidc-broker', HAKEMLI_AWS_REGION: 'eu-central-1', HAKEMLI_BROKER_ROLE_ARN: BROKER_ARN };
const sso = { HAKEMLI_BUCKET_SOURCE: 'sso-profile', HAKEMLI_AWS_SSO_PROFILE: 'dev-profile' };
const stat = {
  HAKEMLI_BUCKET_SOURCE: 'static-dev',
  HAKEMLI_AWS_ACCESS_KEY_ID: ACCESS_KEY,
  HAKEMLI_AWS_SECRET_ACCESS_KEY: SECRET,
  HAKEMLI_STATIC_DEV_CONNECTIONS: 'conn-1, conn-2',
};
const getOidcToken = async () => 'token';

function failure(env: Record<string, string | undefined>, options = { getOidcToken }): ConnectorError {
  try {
    sourceFromEnv(env, options);
  } catch (error) {
    expectClean(error);
    expect(error.code).toBe('invalid_config');
    return error;
  }
  throw new Error('expected sourceFromEnv to throw');
}

describe('sourceFromEnv', () => {
  it('builds each source from its variables', () => {
    expect(sourceFromEnv(oidc, { getOidcToken }).kind).toBe('oidc-broker');
    expect(sourceFromEnv(sso, { getOidcToken }).kind).toBe('sso-profile');
    expect(sourceFromEnv(stat).kind).toBe('static-dev');
  });

  it('parses the static-dev allow-list as comma-separated ids', async () => {
    const source = sourceFromEnv(stat);
    await expect(source.credentialsFor(connection({ id: 'conn-2' }))).resolves.toBeDefined();
    await expect(source.credentialsFor(connection({ id: 'conn-3' }))).rejects.toBeInstanceOf(ConnectorError);
  });

  it('has no silent default for the source selector', () => {
    expect(failure({}).message).toContain('HAKEMLI_BUCKET_SOURCE');
    expect(failure({ HAKEMLI_BUCKET_SOURCE: 'instance-profile' }).message).toContain('HAKEMLI_BUCKET_SOURCE');
    expect(failure({ HAKEMLI_BUCKET_SOURCE: '' }).message).toContain('HAKEMLI_BUCKET_SOURCE');
  });

  it.each([
    ['oidc-broker', oidc, 'HAKEMLI_AWS_REGION'],
    ['oidc-broker', oidc, 'HAKEMLI_BROKER_ROLE_ARN'],
    ['sso-profile', sso, 'HAKEMLI_AWS_SSO_PROFILE'],
    ['static-dev', stat, 'HAKEMLI_AWS_ACCESS_KEY_ID'],
    ['static-dev', stat, 'HAKEMLI_AWS_SECRET_ACCESS_KEY'],
    ['static-dev', stat, 'HAKEMLI_STATIC_DEV_CONNECTIONS'],
  ])('names %s variable %s when it is missing, and when it is blank', (_source, env, name) => {
    const missing: Record<string, string> = { ...(env as Record<string, string>) };
    delete missing[name];
    expect(failure(missing).message).toContain(name);
    expect(failure({ ...missing, [name]: '  ' }).message).toContain(name);
  });

  it('never prints a value, even an invalid one', () => {
    const error = failure({ ...oidc, HAKEMLI_BROKER_ROLE_ARN: `not-an-arn-${SECRET}` });
    expect(error.message).toContain('HAKEMLI_BROKER_ROLE_ARN');
    expect(error.message).not.toContain(SECRET);
    const error2 = failure({ ...stat, HAKEMLI_STATIC_DEV_CONNECTIONS: ' , ,' });
    expect(error2.message).toContain('HAKEMLI_STATIC_DEV_CONNECTIONS');
    expect(error2.message).not.toContain(ACCESS_KEY);
  });

  it('refuses a region outside the standard partition', () => {
    expect(failure({ ...oidc, HAKEMLI_AWS_REGION: 'cn-north-1' }).message).toContain('HAKEMLI_AWS_REGION');
  });

  it('needs the app to supply the OIDC token for oidc-broker', () => {
    expect(failure(oidc, {} as never).message).toContain('getOidcToken');
  });

  it('refuses the sso-profile source on Vercel', async () => {
    const error = await rejection(Promise.resolve().then(() => sourceFromEnv({ ...sso, VERCEL: '1' })));
    expect((error as ConnectorError).code).toBe('source_refused');
  });
});
