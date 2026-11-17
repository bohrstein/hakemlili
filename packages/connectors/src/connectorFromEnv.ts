/**
 * The connector both apps build from their environment, and a stored connection in the shape it takes. S3's source comes
 * from `HAKEMLI_BUCKET_SOURCE`, Google Cloud Storage's from `HAKEMLI_GCS_SOURCE` (docs/engineering/setup.md); either
 * may be absent, not both. A variable that is set but wrong is an error naming it, never a value.
 */
import type { StorageProvider } from '@hakemli/core';
import type { Connection } from './connection';
import { createConnector, type Connector } from './connector';
import { ConnectorError } from './errors';
import { gcsSourceFromEnv } from './gcsSourceFromEnv';
import { sourceFromEnv } from './sourceFromEnv';

export type ConnectorFromEnvOptions = {
  /** Supplies the hosting platform's OIDC token, for `oidc-broker` and `oidc-federation`. */
  getOidcToken?: () => Promise<string>;
};

export function connectorFromEnv(env: Record<string, string | undefined>, options: ConnectorFromEnvOptions = {}): Connector {
  const source = env.HAKEMLI_BUCKET_SOURCE?.trim() ? sourceFromEnv(env, options) : null;
  const gcs = gcsSourceFromEnv(env, options);
  if (!source && !gcs) throw new ConnectorError('invalid_config', { note: 'Set HAKEMLI_BUCKET_SOURCE, HAKEMLI_GCS_SOURCE, or both.' });
  return createConnector({ source, gcs });
}

/** A connection as the database keeps it. */
export type StoredConnection = { id: string; provider?: StorageProvider; bucket: string; region: string | null; prefix: string; roleArn: string | null; externalId: string };

/** S3's with its region (and role, when there is one); Google Cloud Storage's with neither. The connector checks it again. */
export function connectionInput(connection: StoredConnection): Connection {
  if (connection.provider === 'gcs') {
    return { provider: 'gcs', id: connection.id, bucket: connection.bucket, prefix: connection.prefix, externalId: connection.externalId };
  }
  return {
    id: connection.id,
    bucket: connection.bucket,
    region: connection.region ?? '',
    prefix: connection.prefix,
    ...(connection.roleArn ? { roleArn: connection.roleArn } : {}),
    externalId: connection.externalId,
  };
}
