import { describe, expect, it, vi } from 'vitest';
import { ConnectorError } from '../errors';
import { gcsSourceFromEnv } from '../gcsSourceFromEnv';
import { rejection } from './fixtures';

const READER = 'hakemli-reader@hakemli-test.iam.gserviceaccount.com';
const AUDIENCE = '//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/hakemli-vercel/providers/vercel';
const adc = { HAKEMLI_GCS_SOURCE: 'adc', HAKEMLI_GCS_READER: READER };
const federation = { HAKEMLI_GCS_SOURCE: 'oidc-federation', HAKEMLI_GCS_READER: READER, HAKEMLI_GCP_WIF_AUDIENCE: AUDIENCE };
const getOidcToken = async () => 'token';

function failure(env: Record<string, string | undefined>, options = { getOidcToken }): ConnectorError {
  try {
    gcsSourceFromEnv(env, options);
  } catch (error) {
    expect(error).toBeInstanceOf(ConnectorError);
    return error as ConnectorError;
  }
  throw new Error('expected gcsSourceFromEnv to throw');
}

describe('gcsSourceFromEnv', () => {
  it('is nothing without HAKEMLI_GCS_SOURCE, so S3 works alone', () => {
    expect(gcsSourceFromEnv({})).toBeNull();
    expect(gcsSourceFromEnv({ HAKEMLI_GCS_SOURCE: '  ' })).toBeNull();
  });

  it('builds each way in from its variables', () => {
    expect(gcsSourceFromEnv(adc)).toMatchObject({ kind: 'adc', reader: READER });
    expect(gcsSourceFromEnv(federation, { getOidcToken })).toMatchObject({ kind: 'oidc-federation', reader: READER });
  });

  it('names a missing or malformed variable, never its value', () => {
    expect(failure({ HAKEMLI_GCS_SOURCE: 'key-file' }).message).toContain('HAKEMLI_GCS_SOURCE must be adc or oidc-federation');
    const reader = failure({ ...adc, HAKEMLI_GCS_READER: 'someone@example.com' });
    expect(reader).toMatchObject({ code: 'invalid_config' });
    expect(reader.message).toContain('HAKEMLI_GCS_READER');
    expect(reader.message).not.toContain('someone@example.com');
    expect(failure({ ...federation, HAKEMLI_GCP_WIF_AUDIENCE: 'https://example.com/pool' }).message).toContain('HAKEMLI_GCP_WIF_AUDIENCE');
    expect(failure({ HAKEMLI_GCS_SOURCE: 'oidc-federation', HAKEMLI_GCS_READER: READER }).message).toContain('HAKEMLI_GCP_WIF_AUDIENCE');
  });

  it('refuses the operator\'s own login on the hosting platform, and federation without a token supplier', () => {
    expect(failure({ ...adc, VERCEL: '1' })).toMatchObject({ code: 'source_refused' });
    expect(failure(federation, {} as { getOidcToken: () => Promise<string> })).toMatchObject({ code: 'invalid_config' });
  });

  it('reads the gcloud login from the file it is told, or gcloud\'s own place', async () => {
    const readFile = vi.fn<(file: string) => Promise<string>>(async () => Promise.reject(new Error('missing')));
    const access = gcsSourceFromEnv({ ...adc, HAKEMLI_GCP_ADC_FILE: '/tmp/elsewhere.json' }, { readFile });
    expect(await rejection(access?.readerToken() ?? Promise.resolve())).toMatchObject({ code: 'credentials_failed', detail: 'GcpAdcMissing' });
    expect(readFile).toHaveBeenCalledWith('/tmp/elsewhere.json');
    const fallback = vi.fn<(file: string) => Promise<string>>(async () => Promise.reject(new Error('missing')));
    await rejection(gcsSourceFromEnv(adc, { readFile: fallback })?.readerToken() ?? Promise.resolve());
    expect(String(fallback.mock.calls[0]?.[0])).toMatch(/gcloud[/\\]application_default_credentials\.json$/);
  });
});
