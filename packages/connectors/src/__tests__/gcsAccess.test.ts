import { describe, expect, it, vi } from 'vitest';
import { ConnectorError } from '../errors';
import { GCS_READ_SCOPE, adcBaseToken, createGcsAccess, federatedBaseToken } from '../gcsAccess';
import { OIDC_TOKEN, rejection } from './fixtures';

const READER = 'hakemli-reader@hakemli-test.iam.gserviceaccount.com';
const REFRESH = 'fake-refresh-token-1/abcdefghijklmnop';
const CLIENT_SECRET = 'fake-client-secret-qwerty';
const USER_TOKEN = 'fake-user-access-token-ya29';
const READER_TOKEN = 'fake-reader-access-token-ya29';
const AUDIENCE = '//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/hakemli-vercel/providers/vercel';
const ADC = JSON.stringify({ type: 'authorized_user', client_id: 'fake-client.apps.googleusercontent.com', client_secret: CLIENT_SECRET, refresh_token: REFRESH });
const START = Date.parse('2026-11-15T12:00:00.000Z');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Answers Google's endpoints like Google would; records what was asked. */
function google(over: Partial<Record<'user' | 'sts' | 'token' | 'sign', () => Response>> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const href = String(url);
    calls.push({ url: href, init });
    if (href === 'https://oauth2.googleapis.com/token') return (over.user ?? (() => json({ access_token: USER_TOKEN, expires_in: 3599, token_type: 'Bearer' })))();
    if (href === 'https://sts.googleapis.com/v1/token') return (over.sts ?? (() => json({ access_token: USER_TOKEN, expires_in: 3600, token_type: 'Bearer' })))();
    if (href.endsWith(':generateAccessToken')) return (over.token ?? (() => json({ accessToken: READER_TOKEN, expireTime: '2026-11-15T13:00:00Z' })))();
    if (href.endsWith(':signBlob')) return (over.sign ?? (() => json({ keyId: 'k1', signedBlob: Buffer.from('signature-bytes').toString('base64') })))();
    return new Response(null, { status: 599 });
  });
  return { fetch: fetchMock as unknown as typeof fetch, calls };
}

function adcAccess(g: ReturnType<typeof google>, clock = { now: START }, read: (file: string) => Promise<string> = async () => ADC) {
  const now = () => clock.now;
  return createGcsAccess({ kind: 'adc', reader: READER, baseToken: adcBaseToken({ file: '/home/dev/adc.json', fetch: g.fetch, now, read }), fetch: g.fetch, now });
}

const clean = (error: unknown) => {
  expect(error).toBeInstanceOf(ConnectorError);
  const text = `${String(error)} ${JSON.stringify(error)}`;
  for (const secret of [REFRESH, CLIENT_SECRET, USER_TOKEN, READER_TOKEN, OIDC_TOKEN]) expect(text).not.toContain(secret);
  return error as ConnectorError;
};

describe('the reader\'s token from the operator\'s gcloud login', () => {
  it('trades the refresh token for a user token, then asks for a read-only token of the reader with it', async () => {
    const g = google();
    expect(await adcAccess(g).readerToken()).toBe(READER_TOKEN);
    const [user, impersonation] = g.calls;
    expect(user?.init.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(user?.init.body)))).toEqual({
      grant_type: 'refresh_token',
      client_id: 'fake-client.apps.googleusercontent.com',
      client_secret: CLIENT_SECRET,
      refresh_token: REFRESH,
    });
    expect(impersonation?.url).toBe(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${READER}:generateAccessToken`);
    expect((impersonation?.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${USER_TOKEN}`);
    expect(JSON.parse(String(impersonation?.init.body))).toEqual({ scope: [GCS_READ_SCOPE], lifetime: '3600s' });
  });

  it('reuses both tokens while they last, shares one request between callers, and asks again near the end', async () => {
    const g = google();
    const clock = { now: START };
    const access = adcAccess(g, clock);
    await Promise.all([access.readerToken(), access.readerToken(), access.readerToken()]);
    expect(g.calls).toHaveLength(2);
    clock.now = START + 50 * 60_000;
    await access.readerToken();
    expect(g.calls).toHaveLength(2);
    // Under five minutes left: a new reader token (the user token, valid an hour from the start, is near its end too).
    clock.now = START + 56 * 60_000;
    await access.readerToken();
    expect(g.calls.map((call) => call.url.split('/').pop())).toEqual(['token', `${READER}:generateAccessToken`, 'token', `${READER}:generateAccessToken`]);
  });

  it('does not keep a failure', async () => {
    let fail = true;
    const g = google({ token: () => (fail ? json({ error: { message: `denied for ${READER_TOKEN}` } }, 403) : json({ accessToken: READER_TOKEN, expireTime: '2026-11-15T13:00:00Z' })) });
    const access = adcAccess(g);
    const error = clean(await rejection(access.readerToken()));
    expect(error).toMatchObject({ code: 'credentials_failed', detail: 'GcpImpersonation.403' });
    fail = false;
    expect(await access.readerToken()).toBe(READER_TOKEN);
  });

  it('refuses a key file, and says to log in when there is no login', async () => {
    const keyFile = JSON.stringify({ type: 'service_account', private_key: '-----BEGIN PRIVATE KEY-----', client_email: READER });
    const g = google();
    expect(await rejection(adcAccess(g, undefined, async () => keyFile).readerToken())).toMatchObject({ code: 'invalid_config' });
    // Only a user login, even one with every field a user login has.
    const otherKind = JSON.stringify({ ...JSON.parse(ADC), type: 'external_account' });
    expect(await rejection(adcAccess(g, undefined, async () => otherKind).readerToken())).toMatchObject({ code: 'invalid_config' });
    const missing = clean(await rejection(adcAccess(g, undefined, async () => Promise.reject(new Error('ENOENT /home/dev/adc.json'))).readerToken()));
    expect(missing).toMatchObject({ code: 'credentials_failed', detail: 'GcpAdcMissing' });
    expect(missing.message).toContain('gcloud auth application-default login');
    expect(g.calls).toHaveLength(0);
  });

  it('names the step that failed and never what Google answered', async () => {
    const g = google({ user: () => json({ error: 'invalid_grant', error_description: `bad ${REFRESH}` }, 400) });
    expect(clean(await rejection(adcAccess(g).readerToken()))).toMatchObject({ code: 'credentials_failed', detail: 'GcpUserToken.400' });
    const broken = google({ token: () => json({ accessToken: READER_TOKEN }) });
    expect(clean(await rejection(adcAccess(broken).readerToken()))).toMatchObject({ detail: 'GcpImpersonation' });
    const offline = { fetch: (async () => Promise.reject(new Error(`connect failed ${USER_TOKEN}`))) as unknown as typeof fetch, calls: [] };
    expect(clean(await rejection(adcAccess(offline).readerToken()))).toMatchObject({ detail: 'GcpUserToken' });
  });
});

describe('the reader\'s token through workload identity federation', () => {
  it('exchanges the platform\'s OIDC token at Google\'s token service, then acts as the reader', async () => {
    const g = google();
    const now = () => START;
    const access = createGcsAccess({ kind: 'oidc-federation', reader: READER, baseToken: federatedBaseToken({ audience: AUDIENCE, getOidcToken: async () => OIDC_TOKEN, fetch: g.fetch, now }), fetch: g.fetch, now });
    expect(await access.readerToken()).toBe(READER_TOKEN);
    expect(g.calls[0]?.url).toBe('https://sts.googleapis.com/v1/token');
    expect(Object.fromEntries(new URLSearchParams(String(g.calls[0]?.init.body)))).toEqual({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience: AUDIENCE,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token: OIDC_TOKEN,
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    });
  });

  it('fails by name without the OIDC token, or when the exchange is refused', async () => {
    const g = google({ sts: () => json({ error: 'invalid_target' }, 400) });
    const now = () => START;
    const missing = createGcsAccess({ kind: 'oidc-federation', reader: READER, baseToken: federatedBaseToken({ audience: AUDIENCE, getOidcToken: async () => Promise.reject(new Error('no token')), fetch: g.fetch, now }), fetch: g.fetch, now });
    expect(await rejection(missing.readerToken())).toMatchObject({ code: 'credentials_failed', detail: 'OidcToken' });
    const refused = createGcsAccess({ kind: 'oidc-federation', reader: READER, baseToken: federatedBaseToken({ audience: AUDIENCE, getOidcToken: async () => OIDC_TOKEN, fetch: g.fetch, now }), fetch: g.fetch, now });
    expect(clean(await rejection(refused.readerToken()))).toMatchObject({ detail: 'GcpStsExchange.400' });
  });
});

describe('signing as the reader', () => {
  it('sends the bytes to signBlob and returns the signature', async () => {
    const g = google();
    const signature = await adcAccess(g).signBlob(new TextEncoder().encode('string to sign'));
    expect(Buffer.from(signature).toString()).toBe('signature-bytes');
    const call = g.calls.find((c) => c.url.endsWith(':signBlob'));
    expect(JSON.parse(String(call?.init.body))).toEqual({ payload: Buffer.from('string to sign').toString('base64') });
    expect((call?.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${USER_TOKEN}`);
  });

  it('refuses a reader that is not a service account address', () => {
    expect(() => createGcsAccess({ kind: 'adc', reader: 'someone@example.com', baseToken: async () => ({ value: 'x', expiresAt: START }), fetch: google().fetch, now: () => START })).toThrow(ConnectorError);
  });
});
