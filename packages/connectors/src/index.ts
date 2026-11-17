import 'server-only';

/**
 * @hakemli/connectors: bucket access. Server only: the import above makes a client bundle that reaches this package
 * fail to build (docs/architecture/bucket-access.md).
 */
export const PACKAGE_NAME = '@hakemli/connectors' as const;

export { createConnector, DEFAULT_LINK_SECONDS, MAX_LINK_SECONDS, MAX_LINK_SECONDS_TEMPORARY, MAX_RANGE_BYTES } from './connector';
export type { Connector, ConnectorOptions, ListedObject, ListResult, ObjectHead } from './connector';
export type { CheckName, CheckOptions, CheckResult, FailureCode } from './check';
export { connectionSchema, gcsConnectionSchema, isGcs, parseConnection } from './connection';
export type { Connection, GcsConnection, S3Connection } from './connection';
export { createGcsAccess } from './gcsAccess';
export type { GcsAccess } from './gcsAccess';
export { gcsSourceFromEnv } from './gcsSourceFromEnv';
export { connectionInput, connectorFromEnv } from './connectorFromEnv';
export type { StoredConnection } from './connectorFromEnv';
export { createCredentialCache } from './credentialCache';
export type { CredentialCache } from './credentialCache';
export type { CredentialRequest, CredentialSource, Credentials } from './credentials';
export { ConnectorError } from './errors';
export type { ConnectorErrorCode } from './errors';
export { createOidcBrokerSource } from './oidcBrokerSource';
export { createSsoProfileSource } from './ssoProfileSource';
export { createStaticDevSource } from './staticDevSource';
export { sourceFromEnv } from './sourceFromEnv';
