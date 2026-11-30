import 'server-only';

import { headers } from 'next/headers';
import { connectionInput, connectorFromEnv, type Connector } from '@hakemli/connectors';
import { createRateLimiter, type CheckFailure, type ConnectionCheckName } from '@hakemli/core';
import type { ConnectionRecord, MediaGrant } from '@hakemli/db';
import type { CheckOutcome } from './connectionCheck';
import type { ManifestReader } from './importRoute';
import { logEvent } from './log';

/**
 * This server's way into customers' buckets: one connector, built on first use from the environment
 * (docs/engineering/setup.md, `HAKEMLI_BUCKET_SOURCE` for S3, `HAKEMLI_GCS_SOURCE` for Google Cloud Storage). Null when
 * neither is configured; the routes then answer 503 and the connection check says so by name.
 */
let built: Connector | null | undefined;

/** On Vercel each function request carries its OIDC token in a header; `vercel env pull` puts one in the environment. */
async function getOidcToken(): Promise<string> {
  let token: string | null = null;
  try {
    token = (await headers()).get('x-vercel-oidc-token');
  } catch {
    // Outside a request: only the environment can help.
  }
  token ??= process.env.VERCEL_OIDC_TOKEN ?? null;
  if (!token) throw new Error('no OIDC token');
  return token;
}

export function bucketConnector(): Connector | null {
  if (built === undefined) {
    try {
      built = connectorFromEnv(process.env, { getOidcToken });
    } catch (error) {
      // The message names the missing setting and never a value (packages/connectors/src/sourceFromEnv.ts).
      logEvent('bucket.not_configured', { code: (error as { code?: string }).code ?? 'unknown' });
      console.warn(error instanceof Error ? error.message : 'The bucket source is not configured.');
      built = null;
    }
  }
  return built;
}

const toConnectorInput = connectionInput;

/** Signs one key, or null when there is no connector. */
export function signer(): ((connection: MediaGrant['connection'], key: string, expiresIn: number) => Promise<string>) | null {
  const connector = bucketConnector();
  return connector ? (connection, key, expiresIn) => connector.presignGet(toConnectorInput(connection), key, { expiresIn }) : null;
}

/** The origins that read buckets from a browser: the app and the share pages. */
export function readerOrigins(): string[] {
  const origins: string[] = [];
  for (const value of [process.env.HAKEMLI_APP_ORIGIN, process.env.HAKEMLI_SHARE_ORIGIN]) {
    try {
      if (value) origins.push(new URL(value).origin);
    } catch {
      // A malformed setting adds nothing; the check then skips CORS for it.
    }
  }
  return origins;
}

/** Our broker role, shown to customers in the setup command. Null until the AWS account exists (H-05). */
export function brokerRoleArn(): string | null {
  const value = process.env.HAKEMLI_BROKER_ROLE_ARN?.trim();
  return value ? value : null;
}

/** Our Google Cloud Storage reader account, shown to customers in the setup command. Null until it exists (H-19). */
export function gcsReader(): string | null {
  const value = process.env.HAKEMLI_GCS_READER?.trim();
  return value ? value : null;
}

/** Runs the connection check, or null when there is no connector. */
export function checker(): ((connection: ConnectionRecord) => Promise<CheckOutcome>) | null {
  const connector = bucketConnector();
  if (!connector) return null;
  return async (connection) => {
    const result = await connector.checkConnection(toConnectorInput(connection), { origins: readerOrigins() });
    return result.ok
      ? { ok: true, passed: result.passed as ConnectionCheckName[], skipped: result.skipped as ConnectionCheckName[] }
      : { ok: false, failed: result.failed as ConnectionCheckName, code: result.code as CheckFailure, passed: result.passed as ConnectionCheckName[] };
  };
}

/** Reads a manifest from a customer's bucket, or null when there is no connector. */
export function manifestReader(): ManifestReader | null {
  const connector = bucketConnector();
  return connector
    ? {
        head: (connection, key) => connector.head(toConnectorInput(connection), key),
        readRange: (connection, key, range) => connector.readRange(toConnectorInput(connection), key, range),
      }
    : null;
}

// One budget per person per server instance (docs/architecture/bucket-access.md, "Media route").
export const mediaLimiter = createRateLimiter({ limit: 600, windowMs: 60_000 });
export const signLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
export const checkLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
// A step takes a fraction of a second; a running import asks for one after the other.
export const importLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });
// Publishing a report seals a document of up to 25 MB; a person uploads a few, not dozens, a minute.
export const reportLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
export const linkLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
// Freezing asks the database once or twice per question.
export const snapshotLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
// The key API, per calling address: an import sends its items batch after batch, and the database counts each key's day.
export const apiLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });
// Serving the agent skill file: a small read of a static file, modest ceiling per address.
export const skillLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
