/**
 * Organization keys (D-044, migration 0019): what an owner or an admin makes for the command line and coding agents.
 * A key is shown once, when it is made; the database keeps only its hash. Codes: `forbidden` (not an owner or an admin of
 * the organization, or a key asking), `invalid` (a name, role or limit out of bounds).
 */
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export type KeyRole = 'editor' | 'viewer';
export type OrgKey = {
  id: string;
  name: string;
  role: KeyRole;
  /** The key's first characters, to tell it apart: `hk_1a2b3c4d`. */
  prefix: string;
  dailyLimit: number;
  usedToday: number;
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

const keyRows = z.array(
  z.object({
    id: z.string().uuid(),
    name: z.string(),
    role: z.enum(['editor', 'viewer']),
    prefix: z.string().regex(/^hk_[0-9a-f]{8}$/),
    daily_limit: z.number().int(),
    used_today: z.number().int(),
    created_by: z.string().nullable(),
    created_at: instant,
    last_used_at: instant.nullable(),
    revoked_at: instant.nullable(),
  }),
);

/** The organization's keys, live ones first, the newest first. Owners and admins only. */
export async function listKeys(client: RpcClient, orgId: string): Promise<OrgKey[]> {
  return shaped(keyRows, await call(client, 'console_keys', { p_org: orgId })).map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    prefix: row.prefix,
    dailyLimit: row.daily_limit,
    usedToday: row.used_today,
    createdBy: row.created_by,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  }));
}

/** A new key, and its value: shown once and never again. */
export async function createKey(client: RpcClient, orgId: string, input: { name: string; role: KeyRole; dailyLimit?: number }): Promise<{ id: string; key: string }> {
  return shaped(
    z.object({ id: z.string().uuid(), key: z.string().regex(/^hk_[0-9a-f]{64}$/) }),
    await call(client, 'console_key_create', { p_org: orgId, p_name: input.name, p_role: input.role, ...(input.dailyLimit !== undefined ? { p_daily_limit: input.dailyLimit } : {}) }),
  );
}

/** Stops a key at once, for good. */
export async function revokeKey(client: RpcClient, id: string): Promise<void> {
  await call(client, 'console_key_revoke', { p_id: id });
}

export type KeyIdentity = { org: string; slug: string; role: KeyRole; name: string; dailyLimit: number; usedToday: number };

/** What a key is: its organization, role and budget. Counts as one of the key's calls. */
export async function openKey(client: RpcClient, key: string): Promise<KeyIdentity> {
  const data = shaped(
    z.object({ org: z.string().uuid(), slug: z.string(), role: z.enum(['editor', 'viewer']), name: z.string(), daily_limit: z.number().int(), used_today: z.number().int() }),
    await call(client, 'api_open', { p_key: key }),
  );
  return { org: data.org, slug: data.slug, role: data.role, name: data.name, dailyLimit: data.daily_limit, usedToday: data.used_today };
}

/**
 * An `RpcClient` that runs every call through a key (`api_call`): the typed wrappers of this package then work with a
 * key as they do with a session. `transport` reaches `api_call` (the database directly, or the web server's API).
 */
export function keyClient(transport: RpcClient, key: string): RpcClient {
  return { rpc: (fn, args) => transport.rpc('api_call', { p_key: key, p_function: fn, p_args: args ?? {} }) };
}
