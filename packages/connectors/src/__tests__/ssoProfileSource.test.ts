import { describe, expect, it, vi } from 'vitest';
import { ConnectorError } from '../errors';
import { createSsoProfileSource } from '../ssoProfileSource';
import { ACCESS_KEY, connection, expectClean, fixedNow, rejection, SECRET, SESSION_TOKEN } from './fixtures';

describe('sso-profile source', () => {
  it('reads the profile directly and maps the expiry', async () => {
    const clock = fixedNow();
    const load = vi.fn(async () => ({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET, sessionToken: SESSION_TOKEN, expiration: clock.at(3600) }));
    const source = createSsoProfileSource({ profile: 'dev', env: {}, now: clock.now, load });
    const credentials = await source.credentialsFor(connection({ roleArn: undefined, externalId: undefined }));
    expect(credentials).toEqual({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET, sessionToken: SESSION_TOKEN, expiresAt: clock.at(3600) });
    expect(load).toHaveBeenCalledWith('dev');
    expect(source.kind).toBe('sso-profile');
  });

  it('refuses to exist when VERCEL is set', () => {
    expect(() => createSsoProfileSource({ profile: 'dev', env: { VERCEL: '1' } })).toThrow(ConnectorError);
    try {
      createSsoProfileSource({ profile: 'dev', env: { VERCEL: '1' } });
    } catch (error) {
      expect((error as ConnectorError).code).toBe('source_refused');
    }
  });

  it('requires a profile name', () => {
    expect(() => createSsoProfileSource({ profile: '', env: {} })).toThrow(ConnectorError);
  });

  it('caches until near expiry', async () => {
    const clock = fixedNow();
    const load = vi.fn(async () => ({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET, sessionToken: SESSION_TOKEN, expiration: clock.at(3600) }));
    const source = createSsoProfileSource({ profile: 'dev', env: {}, now: clock.now, load });
    await source.credentialsFor(connection());
    await source.credentialsFor(connection());
    expect(load).toHaveBeenCalledTimes(1);
    clock.advance(3300);
    await source.credentialsFor(connection());
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reports a failed login without forwarding the SDK text', async () => {
    const load = vi.fn(async () => {
      throw new Error(`token ${SESSION_TOKEN} expired`);
    });
    const error = await rejection(createSsoProfileSource({ profile: 'dev', env: {}, load }).credentialsFor(connection()));
    expectClean(error);
    expect(error.code).toBe('credentials_failed');
  });
});
