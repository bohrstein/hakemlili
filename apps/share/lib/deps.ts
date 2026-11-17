import 'server-only';

import { cookies, headers } from 'next/headers';
import { connectionInput, connectorFromEnv, type Connector } from '@hakemli/connectors';
import { createRateLimiter, LOCALE_COOKIE, resolveLocale } from '@hakemli/core';
import { openShared, sharedMedia, type RpcClient, type SharedConnection } from '@hakemli/db';
import { logEvent } from './log';
import type { ShareDeps } from './share';

/** How long one database call may take before the visitor gets "try again" instead of a platform timeout. */
const BUDGET_MS = 6000;

/**
 * The database as a visitor: the anonymous key and nothing else, so the share functions' own check of the link's
 * secret is the only door (docs/architecture/data-model.md, "Who reads what"). PostgREST over fetch, answered the way a
 * Supabase client answers, so the typed wrappers of `@hakemli/db` work unchanged.
 */
function visitor(): RpcClient {
  const url = (process.env.HAKEMLI_SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.HAKEMLI_SUPABASE_ANON_KEY ?? '';
  return {
    async rpc(fn, args = {}) {
      if (!url || !key) throw new Error('the database is not configured');
      const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        cache: 'no-store',
        signal: AbortSignal.timeout(BUDGET_MS),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) return { data: null, error: { code: (body as { code?: string } | null)?.code ?? String(response.status) } };
      return { data: body, error: null };
    },
  };
}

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

/** The same way into customers' buckets as the web app's (apps/web/lib/bucket.ts); null when no source is configured. */
function connector(): Connector | null {
  if (built === undefined) {
    try {
      built = connectorFromEnv(process.env, { getOidcToken });
    } catch (error) {
      logEvent('bucket.not_configured', { code: (error as { code?: string }).code ?? 'unknown' });
      built = null;
    }
  }
  return built;
}

function signer(): ShareDeps['sign'] {
  const c = connector();
  if (!c) return null;
  return (connection: SharedConnection, key: string, expiresIn: number) =>
    c.presignGet(connectionInput(connection), key, { expiresIn });
}

const mediaLimiter = createRateLimiter({ limit: 600, windowMs: 60_000 });
// A person reading a report opens it and its media; 1,200 requests a minute is far more than that, and far less than a
// search for secrets needs.
const visitorLimiter = createRateLimiter({ limit: 1200, windowMs: 60_000 });

/** The visitor's address as the platform puts it first in `x-forwarded-for`, or null. */
async function visitorOf(): Promise<string | null> {
  const first = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim();
  return first ? first : null;
}

/** This origin as visitors reach it: the configured one, else the request's. */
function selfOrigin(requestOrigin: string): string {
  try {
    return new URL(process.env.HAKEMLI_SHARE_ORIGIN ?? '').origin;
  } catch {
    return requestOrigin;
  }
}

export async function shareDeps(requestOrigin: string): Promise<ShareDeps> {
  const client = visitor();
  return {
    open: (token) => openShared(client, token),
    media: (token, key) => sharedMedia(client, token, key),
    sign: signer(),
    vaultKey: process.env.HAKEMLI_VAULT_KEY ?? '',
    self: selfOrigin(requestOrigin),
    locale: resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value),
    limiter: mediaLimiter,
    visitors: visitorLimiter,
    visitor: await visitorOf(),
    now: () => Date.now(),
  };
}
