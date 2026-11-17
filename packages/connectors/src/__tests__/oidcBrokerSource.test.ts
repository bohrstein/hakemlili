import { AssumeRoleCommand, AssumeRoleWithWebIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectorError } from '../errors';
import { createOidcBrokerSource } from '../oidcBrokerSource';
import { ACCESS_KEY, BROKER_ARN, connection, expectClean, EXTERNAL_ID, fixedNow, OIDC_TOKEN, rejection, SECRET, SESSION_TOKEN } from './fixtures';

type Sent = { command: unknown };

function mockSts(clock: ReturnType<typeof fixedNow>, behaviour: { web?: () => unknown; role?: () => unknown } = {}) {
  const sent: Sent[] = [];
  let n = 0;
  const spy = vi.spyOn(STSClient.prototype, 'send').mockImplementation((async (command: unknown) => {
    sent.push({ command });
    n += 1;
    if (command instanceof AssumeRoleWithWebIdentityCommand) {
      if (behaviour.web) return behaviour.web();
      return { Credentials: { AccessKeyId: `BROKER${n}`, SecretAccessKey: `${SECRET}-broker`, SessionToken: `${SESSION_TOKEN}-broker`, Expiration: clock.at(3600) } };
    }
    if (command instanceof AssumeRoleCommand) {
      if (behaviour.role) return behaviour.role();
      return { Credentials: { AccessKeyId: ACCESS_KEY, SecretAccessKey: SECRET, SessionToken: SESSION_TOKEN, Expiration: clock.at(3600) } };
    }
    throw new Error('unexpected command');
  }) as never);
  const inputs = <T>(cls: new (...a: never[]) => T) => sent.filter((s) => s.command instanceof cls).map((s) => (s.command as { input: Record<string, unknown> }).input);
  return { spy, inputs };
}

const make = (clock: ReturnType<typeof fixedNow>, getOidcToken = async () => OIDC_TOKEN) =>
  createOidcBrokerSource({ brokerRoleArn: BROKER_ARN, region: 'eu-central-1', getOidcToken, now: clock.now });

afterEach(() => vi.restoreAllMocks());

describe('oidc-broker source', () => {
  it('exchanges the OIDC token for the broker role, then assumes the customer role with the external id', async () => {
    const clock = fixedNow();
    const { inputs } = mockSts(clock);
    const credentials = await make(clock).credentialsFor(connection());
    expect(credentials).toMatchObject({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET, sessionToken: SESSION_TOKEN });
    expect(credentials.expiresAt).toEqual(clock.at(3600));
    expect(inputs(AssumeRoleWithWebIdentityCommand)).toEqual([
      expect.objectContaining({ RoleArn: BROKER_ARN, WebIdentityToken: OIDC_TOKEN }),
    ]);
    expect(inputs(AssumeRoleCommand)).toEqual([
      expect.objectContaining({ RoleArn: connection().roleArn, ExternalId: EXTERNAL_ID, DurationSeconds: 3600 }),
    ]);
  });

  it.each([
    ['roleArn', { roleArn: undefined }],
    ['externalId', { externalId: undefined }],
  ])('refuses a connection without %s and calls nothing', async (_name, over) => {
    const clock = fixedNow();
    const { spy } = mockSts(clock);
    const error = await rejection(make(clock).credentialsFor(connection(over)));
    expectClean(error);
    expect(error.code).toBe('source_refused');
    expect(spy).not.toHaveBeenCalled();
  });

  it('shares broker credentials across connections and caches customer credentials per connection', async () => {
    const clock = fixedNow();
    const { inputs } = mockSts(clock);
    const source = make(clock);
    await source.credentialsFor(connection({ id: 'one' }));
    await source.credentialsFor(connection({ id: 'one' }));
    await source.credentialsFor(connection({ id: 'two' }));
    expect(inputs(AssumeRoleWithWebIdentityCommand)).toHaveLength(1);
    expect(inputs(AssumeRoleCommand)).toHaveLength(2);
  });

  it('never serves one connection the credentials of another, however their ids and external ids are spelled', async () => {
    // Joined with colons, these two connections would read as the same three values.
    const roleA = 'arn:aws:iam::123456789012:role/hakemli-a';
    const roleB = 'arn:aws:iam::123456789012:role/hakemli-b';
    const first = connection({ id: 'q', roleArn: roleA, externalId: `AAAAAAAAAAAAAAAA:${roleB}:BBBBBBBBBBBBBBBB` });
    const second = connection({ id: `q:${roleA}:AAAAAAAAAAAAAAAA`, roleArn: roleB, externalId: 'BBBBBBBBBBBBBBBB' });
    const clock = fixedNow();
    const { inputs } = mockSts(clock);
    const source = make(clock);
    await source.credentialsFor(first);
    await source.credentialsFor(second);
    expect(inputs(AssumeRoleCommand).map((input) => input.RoleArn)).toEqual([roleA, roleB]);
  });

  it('refreshes customer credentials near expiry and honours the link lifetime', async () => {
    const clock = fixedNow();
    const { inputs } = mockSts(clock);
    const source = make(clock);
    await source.credentialsFor(connection(), { validForSeconds: 2700 });
    clock.advance(900); // 2700 s left: not enough for a 2700 s link
    await source.credentialsFor(connection(), { validForSeconds: 2700 });
    expect(inputs(AssumeRoleCommand)).toHaveLength(2);
    await source.credentialsFor(connection(), { validForSeconds: 900 });
    expect(inputs(AssumeRoleCommand)).toHaveLength(2); // a 900 s link is fine with 3600 s left
  });

  it('gives concurrent callers one pair of calls', async () => {
    const clock = fixedNow();
    const { inputs } = mockSts(clock);
    const source = make(clock);
    await Promise.all([source.credentialsFor(connection()), source.credentialsFor(connection()), source.credentialsFor(connection())]);
    expect(inputs(AssumeRoleWithWebIdentityCommand)).toHaveLength(1);
    expect(inputs(AssumeRoleCommand)).toHaveLength(1);
  });

  it('reports a wrong trust policy or external id as a customer-role denial, without secrets', async () => {
    const clock = fixedNow();
    mockSts(clock, { role: () => { throw Object.assign(new Error(`not authorized ${EXTERNAL_ID} ${SECRET}`), { name: 'AccessDenied' }); } });
    const error = await rejection(make(clock).credentialsFor(connection()));
    expectClean(error);
    expect(error.code).toBe('credentials_failed');
    expect(error.detail).toBe('CustomerRoleDenied');
  });

  it('reports a failing broker exchange without the token', async () => {
    const clock = fixedNow();
    mockSts(clock, { web: () => { throw Object.assign(new Error(`bad token ${OIDC_TOKEN}`), { name: 'InvalidIdentityToken' }); } });
    const error = await rejection(make(clock).credentialsFor(connection()));
    expectClean(error);
    expect(error.code).toBe('credentials_failed');
    expect(error.detail).toBe('BrokerInvalidIdentityToken');
  });

  it('reports an unavailable OIDC token without forwarding the thrown text', async () => {
    const clock = fixedNow();
    const { spy } = mockSts(clock);
    const error = await rejection(make(clock, async () => { throw new Error(`no token ${OIDC_TOKEN}`); }).credentialsFor(connection()));
    expectClean(error);
    expect(error.detail).toBe('OidcTokenUnavailable');
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not cache a failed exchange', async () => {
    const clock = fixedNow();
    let fail = true;
    const { inputs } = mockSts(clock, { role: () => {
      if (fail) throw Object.assign(new Error('x'), { name: 'ServiceUnavailable' });
      return { Credentials: { AccessKeyId: ACCESS_KEY, SecretAccessKey: SECRET, SessionToken: SESSION_TOKEN, Expiration: clock.at(3600) } };
    } });
    const source = make(clock);
    await expect(source.credentialsFor(connection())).rejects.toBeInstanceOf(ConnectorError);
    fail = false;
    await expect(source.credentialsFor(connection())).resolves.toMatchObject({ accessKeyId: ACCESS_KEY });
    expect(inputs(AssumeRoleCommand)).toHaveLength(2);
  });

  it('rejects an incomplete STS answer', async () => {
    const clock = fixedNow();
    mockSts(clock, { role: () => ({ Credentials: { AccessKeyId: ACCESS_KEY } }) });
    const error = await rejection(make(clock).credentialsFor(connection()));
    expectClean(error);
    expect(error.code).toBe('credentials_failed');
  });
});
