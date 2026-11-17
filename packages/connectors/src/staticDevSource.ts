/**
 * Interim credential source: one read-only IAM user's key from the environment (docs/architecture/bucket-access.md).
 *
 * Confused-deputy guard: these are OUR credentials, not a per-customer role. Without an allow-list, any organization that
 * typed our bucket's name into a connection would read our files. So the source serves only the connection ids it was
 * given and refuses every other one with a named error.
 */
import type { CredentialSource } from './credentials';
import { ConnectorError } from './errors';

export type StaticDevOptions = {
  accessKeyId: string;
  secretAccessKey: string;
  allowedConnectionIds: readonly string[];
};

export function createStaticDevSource(options: StaticDevOptions): CredentialSource {
  const allowed = new Set(options.allowedConnectionIds);
  if (!options.accessKeyId || !options.secretAccessKey) {
    throw new ConnectorError('invalid_config', { note: 'The static-dev source needs an access key id and a secret.' });
  }
  if (allowed.size === 0) throw new ConnectorError('invalid_config', { note: 'The static-dev source needs at least one allowed connection id.' });
  return {
    kind: 'static-dev',
    async credentialsFor(connection) {
      if (!allowed.has(connection.id)) {
        throw new ConnectorError('source_refused', { detail: 'NotInAllowList', note: 'The static-dev source does not serve this connection.' });
      }
      return { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey };
    },
  };
}
