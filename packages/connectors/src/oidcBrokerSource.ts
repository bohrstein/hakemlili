/**
 * Production credential source: the chain in docs/architecture/bucket-access.md.
 * An OIDC token (injected by the app, so this package depends on no hosting SDK) is exchanged for the broker role, which
 * then assumes the customer's role with that customer's external id. Both `roleArn` and `externalId` are mandatory.
 */
import { AssumeRoleCommand, AssumeRoleWithWebIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import type { S3Connection } from './connection';
import { createCredentialCache } from './credentialCache';
import { AWS_REQUEST_LIMITS, type CredentialSource, type Credentials } from './credentials';
import { ConnectorError } from './errors';

export type OidcBrokerOptions = {
  brokerRoleArn: string;
  /** Region of the STS endpoint. */
  region: string;
  getOidcToken: () => Promise<string>;
  now?: () => Date;
};

const SESSION_SECONDS = 3600;

type StsCredentials = { AccessKeyId?: string; SecretAccessKey?: string; SessionToken?: string; Expiration?: Date };

function toCredentials(raw: StsCredentials | undefined): Credentials {
  if (!raw?.AccessKeyId || !raw.SecretAccessKey || !raw.SessionToken || !raw.Expiration) {
    throw new ConnectorError('credentials_failed', { detail: 'IncompleteResponse' });
  }
  return { accessKeyId: raw.AccessKeyId, secretAccessKey: raw.SecretAccessKey, sessionToken: raw.SessionToken, expiresAt: raw.Expiration };
}

function errorName(error: unknown): string {
  return typeof (error as { name?: unknown })?.name === 'string' ? (error as { name: string }).name : 'Unknown';
}

export function createOidcBrokerSource(options: OidcBrokerOptions): CredentialSource {
  const now = options.now ?? (() => new Date());
  const cache = createCredentialCache({ now });

  const fetchBroker = async (): Promise<Credentials> => {
    let token: string;
    try {
      token = await options.getOidcToken();
    } catch {
      throw new ConnectorError('credentials_failed', { detail: 'OidcTokenUnavailable' });
    }
    if (typeof token !== 'string' || token.length === 0) {
      throw new ConnectorError('credentials_failed', { detail: 'OidcTokenUnavailable' });
    }
    try {
      const sts = new STSClient({ region: options.region, requestHandler: AWS_REQUEST_LIMITS });
      const out = await sts.send(
        new AssumeRoleWithWebIdentityCommand({
          RoleArn: options.brokerRoleArn,
          RoleSessionName: 'hakemli-broker',
          WebIdentityToken: token,
          DurationSeconds: SESSION_SECONDS,
        }),
      );
      return toCredentials(out.Credentials);
    } catch (error) {
      if (error instanceof ConnectorError) throw error;
      throw new ConnectorError('credentials_failed', { detail: 'Broker' + errorName(error).slice(0, 40) });
    }
  };

  const fetchCustomer = async (connection: S3Connection & { roleArn: string; externalId: string }): Promise<Credentials> => {
    const broker = await cache.get('broker', fetchBroker);
    try {
      const sts = new STSClient({
        region: options.region,
        requestHandler: AWS_REQUEST_LIMITS,
        credentials: { accessKeyId: broker.accessKeyId, secretAccessKey: broker.secretAccessKey, sessionToken: broker.sessionToken },
      });
      const out = await sts.send(
        new AssumeRoleCommand({
          RoleArn: connection.roleArn,
          RoleSessionName: `hakemli-${connection.id}`.replace(/[^\w+=,.@-]/g, '-').slice(0, 64),
          ExternalId: connection.externalId,
          DurationSeconds: SESSION_SECONDS,
        }),
      );
      return toCredentials(out.Credentials);
    } catch (error) {
      if (error instanceof ConnectorError) throw error;
      // AccessDenied here means the customer's trust policy or external id is wrong.
      const detail = errorName(error) === 'AccessDenied' ? 'CustomerRoleDenied' : 'Customer' + errorName(error).slice(0, 40);
      throw new ConnectorError('credentials_failed', { detail });
    }
  };

  return {
    kind: 'oidc-broker',
    async credentialsFor(connection, request) {
      if (!connection.roleArn || !connection.externalId) {
        throw new ConnectorError('source_refused', { note: 'The oidc-broker source needs both roleArn and externalId.' });
      }
      const { roleArn, externalId } = connection;
      // As JSON, so no choice of id, role and external id can be read as another connection's three values.
      const key = JSON.stringify(['customer', connection.id, roleArn, externalId]);
      return cache.get(key, () => fetchCustomer({ ...connection, roleArn, externalId }), request?.validForSeconds ?? 0);
    },
  };
}
