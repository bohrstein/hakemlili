/**
 * Picks the credential source from environment variables (names: docs/engineering/setup.md). No silent default: a missing
 * or inconsistent variable is an error that names the variable and never prints a value. Never an `AWS_*` name.
 */
import { z } from 'zod';
import { regionSchema } from './connection';
import type { CredentialSource } from './credentials';
import { ConnectorError } from './errors';
import { createOidcBrokerSource } from './oidcBrokerSource';
import { createSsoProfileSource } from './ssoProfileSource';
import { createStaticDevSource } from './staticDevSource';

export type SourceFromEnvOptions = {
  /** Supplies the hosting platform's OIDC token. Required for `oidc-broker`. */
  getOidcToken?: () => Promise<string>;
  now?: () => Date;
};

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const text = (name: string) => z.preprocess(blank, z.string({ required_error: `${name} is required` }).trim().min(1));

const brokerArn = z
  .string()
  .regex(/^arn:aws:iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/, 'must be an IAM role ARN');

const envSchema = z.discriminatedUnion('HAKEMLI_BUCKET_SOURCE', [
  z.object({
    HAKEMLI_BUCKET_SOURCE: z.literal('oidc-broker'),
    HAKEMLI_AWS_REGION: z.preprocess(blank, regionSchema),
    HAKEMLI_BROKER_ROLE_ARN: z.preprocess(blank, brokerArn),
  }),
  z.object({
    HAKEMLI_BUCKET_SOURCE: z.literal('sso-profile'),
    HAKEMLI_AWS_SSO_PROFILE: text('HAKEMLI_AWS_SSO_PROFILE'),
  }),
  z.object({
    HAKEMLI_BUCKET_SOURCE: z.literal('static-dev'),
    HAKEMLI_AWS_ACCESS_KEY_ID: text('HAKEMLI_AWS_ACCESS_KEY_ID'),
    HAKEMLI_AWS_SECRET_ACCESS_KEY: text('HAKEMLI_AWS_SECRET_ACCESS_KEY'),
    HAKEMLI_STATIC_DEV_CONNECTIONS: z.preprocess(
      blank,
      z
        .string()
        .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
        .refine((ids) => ids.length > 0, 'must list at least one connection id'),
    ),
  }),
]);

export function sourceFromEnv(env: Record<string, string | undefined>, options: SourceFromEnvOptions = {}): CredentialSource {
  const selector = env.HAKEMLI_BUCKET_SOURCE;
  const known = selector === 'oidc-broker' || selector === 'sso-profile' || selector === 'static-dev';
  if (!known) {
    throw new ConnectorError('invalid_config', { note: 'HAKEMLI_BUCKET_SOURCE must be one of oidc-broker, sso-profile, static-dev.' });
  }
  const parsed = envSchema.safeParse({ ...env, HAKEMLI_BUCKET_SOURCE: selector });
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'HAKEMLI_BUCKET_SOURCE')))];
    throw new ConnectorError('invalid_config', { note: `Missing or invalid: ${names.join(', ')}.` });
  }
  const value = parsed.data;
  switch (value.HAKEMLI_BUCKET_SOURCE) {
    case 'oidc-broker': {
      if (!options.getOidcToken) throw new ConnectorError('invalid_config', { note: 'The oidc-broker source needs the app to supply getOidcToken.' });
      return createOidcBrokerSource({
        brokerRoleArn: value.HAKEMLI_BROKER_ROLE_ARN,
        region: value.HAKEMLI_AWS_REGION,
        getOidcToken: options.getOidcToken,
        now: options.now,
      });
    }
    case 'sso-profile':
      return createSsoProfileSource({ profile: value.HAKEMLI_AWS_SSO_PROFILE, env, now: options.now });
    case 'static-dev':
      return createStaticDevSource({
        accessKeyId: value.HAKEMLI_AWS_ACCESS_KEY_ID,
        secretAccessKey: value.HAKEMLI_AWS_SECRET_ACCESS_KEY,
        allowedConnectionIds: value.HAKEMLI_STATIC_DEV_CONNECTIONS,
      });
  }
}
