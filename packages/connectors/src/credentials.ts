/**
 * Credential types shared by the sources (docs/architecture/bucket-access.md, Credential sources).
 */
import type { S3Connection } from './connection';

export type Credentials = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Absent for static keys, which are reused indefinitely. */
  expiresAt?: Date;
};

export type CredentialRequest = {
  /** How long the caller needs the credentials to stay valid (a presigned link's lifetime). Default 0. */
  validForSeconds?: number;
};

/**
 * Limits for every AWS SDK client of this package. A media request waits on these calls, so a hung endpoint must turn
 * into an error quickly instead of holding the function open until the platform kills it.
 */
export const AWS_REQUEST_LIMITS = { connectionTimeout: 5_000, requestTimeout: 15_000 } as const;

export type CredentialSource = {
  kind: 'oidc-broker' | 'sso-profile' | 'static-dev';
  credentialsFor(connection: S3Connection, request?: CredentialRequest): Promise<Credentials>;
};
