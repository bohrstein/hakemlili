// Runs only with `pnpm --filter @hakemli/connectors test:local` (never in the gate). It signs one real object through
// the developer's SSO profile and fetches one byte. Reads its target from the environment; nothing real is in the repo:
//   HAKEMLI_LOCAL_BUCKET, HAKEMLI_LOCAL_REGION, HAKEMLI_LOCAL_PREFIX, HAKEMLI_AWS_SSO_PROFILE
import { describe, expect, it } from 'vitest';
import { createConnector } from '../connector';
import { createSsoProfileSource } from '../ssoProfileSource';

const { HAKEMLI_LOCAL_BUCKET: bucket, HAKEMLI_LOCAL_REGION: region, HAKEMLI_LOCAL_PREFIX: prefix, HAKEMLI_AWS_SSO_PROFILE: profile } = process.env;
const ready = Boolean(bucket && region && prefix && profile);

describe.skipIf(!ready)('connector against a real development bucket (SSO profile)', () => {
  it('lists, signs and fetches one real object', async () => {
    const connection = { id: 'local-dev', bucket: bucket as string, region: region as string, prefix: prefix as string };
    const connector = createConnector({ source: createSsoProfileSource({ profile: profile as string }) });

    const listed = await connector.list(connection, { limit: 20 });
    const sample = listed.objects.find((o) => o.size > 0);
    expect(sample, 'the prefix must hold at least one non-empty object').toBeDefined();

    const url = await connector.presignGet(connection, (sample as { key: string }).key, { expiresIn: 300 });
    const response = await fetch(url, { headers: { Range: 'bytes=0-0' } });
    await response.body?.cancel();
    expect([200, 206]).toContain(response.status);
  });

  // The check sends `Origin` and preflight headers from the server; this is the one place that proves the runtime's
  // fetch lets them through and that the bucket answers them as the check expects.
  it('passes the connection check up to CORS, and with CORS when HAKEMLI_APP_ORIGIN is set', async () => {
    const connection = { id: 'local-dev', bucket: bucket as string, region: region as string, prefix: prefix as string };
    const connector = createConnector({ source: createSsoProfileSource({ profile: profile as string }) });
    const origin = process.env.HAKEMLI_APP_ORIGIN;
    const result = await connector.checkConnection(connection, { origins: origin ? [origin] : [] });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  });
});

if (!ready) {
  // Without this, an unset environment looks like a pass.
  console.warn('connector.local.test: set HAKEMLI_LOCAL_BUCKET, HAKEMLI_LOCAL_REGION, HAKEMLI_LOCAL_PREFIX and HAKEMLI_AWS_SSO_PROFILE to run it.');
}
