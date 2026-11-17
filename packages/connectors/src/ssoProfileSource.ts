/**
 * Laptop credential source: the developer's own SSO identity, read directly (no role assumption). It must never exist
 * on Vercel, where `VERCEL` is set (docs/architecture/bucket-access.md).
 */
import { fromSSO } from '@aws-sdk/credential-providers';
import { createCredentialCache } from './credentialCache';
import type { CredentialSource, Credentials } from './credentials';
import { ConnectorError } from './errors';

type RawCredentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; expiration?: Date };

export type SsoProfileOptions = {
  profile: string;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  /** Replaces `fromSSO`; for tests. */
  load?: (profile: string) => Promise<RawCredentials>;
};

export function createSsoProfileSource(options: SsoProfileOptions): CredentialSource {
  const env = options.env ?? process.env;
  if (env.VERCEL) throw new ConnectorError('source_refused', { note: 'The sso-profile source is for a developer laptop and is refused when VERCEL is set.' });
  if (!options.profile) throw new ConnectorError('invalid_config', { note: 'HAKEMLI_AWS_SSO_PROFILE is required.' });
  const cache = createCredentialCache({ now: options.now ?? (() => new Date()) });
  const load = options.load ?? ((profile: string) => fromSSO({ profile })());

  return {
    kind: 'sso-profile',
    async credentialsFor(_connection, request) {
      return cache.get(
        'sso',
        async (): Promise<Credentials> => {
          try {
            const raw = await load(options.profile);
            return { accessKeyId: raw.accessKeyId, secretAccessKey: raw.secretAccessKey, sessionToken: raw.sessionToken, expiresAt: raw.expiration };
          } catch {
            throw new ConnectorError('credentials_failed', { detail: 'SsoProfile', note: 'Run the AWS SSO login for the configured profile.' });
          }
        },
        request?.validForSeconds ?? 0,
      );
    },
  };
}
