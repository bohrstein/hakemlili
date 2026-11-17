/**
 * Picks Google Cloud Storage's way in from environment variables (names: docs/engineering/setup.md), beside
 * `sourceFromEnv` for S3. Without `HAKEMLI_GCS_SOURCE` there is none: Google Cloud Storage connections then fail by name,
 * and S3 ones work as before. A set but inconsistent variable is an error that names the variable, never a value.
 */
import { z } from 'zod';
import { ConnectorError } from './errors';
import { READER_EMAIL, adcBaseToken, createGcsAccess, defaultAdcFile, federatedBaseToken, type GcsAccess } from './gcsAccess';

export type GcsSourceFromEnvOptions = {
  /** Supplies the hosting platform's OIDC token. Required for `oidc-federation`. */
  getOidcToken?: () => Promise<string>;
  now?: () => number;
  fetch?: typeof fetch;
  /** Replaces reading the gcloud login file; for tests. */
  readFile?: (file: string) => Promise<string>;
};

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim() : v);
const reader = z.preprocess(blank, z.string({ required_error: 'required' }).regex(READER_EMAIL));
const AUDIENCE = /^\/\/iam\.googleapis\.com\/projects\/\d{1,20}\/locations\/global\/workloadIdentityPools\/[a-z0-9-]{4,32}\/providers\/[a-z0-9-]{4,32}$/;

const envSchema = z.discriminatedUnion('HAKEMLI_GCS_SOURCE', [
  z.object({
    HAKEMLI_GCS_SOURCE: z.literal('adc'),
    HAKEMLI_GCS_READER: reader,
    HAKEMLI_GCP_ADC_FILE: z.preprocess(blank, z.string().optional()),
  }),
  z.object({
    HAKEMLI_GCS_SOURCE: z.literal('oidc-federation'),
    HAKEMLI_GCS_READER: reader,
    HAKEMLI_GCP_WIF_AUDIENCE: z.preprocess(blank, z.string({ required_error: 'required' }).regex(AUDIENCE)),
  }),
]);

export function gcsSourceFromEnv(env: Record<string, string | undefined>, options: GcsSourceFromEnvOptions = {}): GcsAccess | null {
  const selector = env.HAKEMLI_GCS_SOURCE?.trim();
  if (!selector) return null;
  if (selector !== 'adc' && selector !== 'oidc-federation') {
    throw new ConnectorError('invalid_config', { note: 'HAKEMLI_GCS_SOURCE must be adc or oidc-federation.' });
  }
  const parsed = envSchema.safeParse({ ...env, HAKEMLI_GCS_SOURCE: selector });
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'HAKEMLI_GCS_SOURCE')))];
    throw new ConnectorError('invalid_config', { note: `Missing or invalid: ${names.join(', ')}.` });
  }
  const now = options.now ?? (() => Date.now());
  const fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const value = parsed.data;
  if (value.HAKEMLI_GCS_SOURCE === 'adc') {
    // The operator's own login belongs on their laptop, never on the hosting platform.
    if (env.VERCEL) throw new ConnectorError('source_refused', { note: 'The adc source is for a developer laptop and is refused when VERCEL is set.' });
    return createGcsAccess({
      kind: 'adc',
      reader: value.HAKEMLI_GCS_READER,
      baseToken: adcBaseToken({ file: value.HAKEMLI_GCP_ADC_FILE ?? defaultAdcFile(env), fetch: fetchImpl, now, read: options.readFile }),
      fetch: fetchImpl,
      now,
    });
  }
  if (!options.getOidcToken) throw new ConnectorError('invalid_config', { note: 'The oidc-federation source needs the app to supply getOidcToken.' });
  return createGcsAccess({
    kind: 'oidc-federation',
    reader: value.HAKEMLI_GCS_READER,
    baseToken: federatedBaseToken({ audience: value.HAKEMLI_GCP_WIF_AUDIENCE, getOidcToken: options.getOidcToken, fetch: fetchImpl, now }),
    fetch: fetchImpl,
    now,
  });
}
