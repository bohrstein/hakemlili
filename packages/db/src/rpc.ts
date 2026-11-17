/**
 * How every wrapper calls the database: as the signed-in person, through a Supabase client. A refusal becomes a
 * `DbError` with a closed code and an answer of the wrong shape is refused, so nothing unchecked reaches the interface.
 */
import { z } from 'zod';

/** What a wrapper needs from a Supabase client. Structural, so a test can stand in for it. */
export type RpcClient = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

export type DbErrorCode = 'forbidden' | 'invalid' | 'conflict' | 'not_found' | 'last_owner' | 'in_use' | 'signed_out' | 'over_budget' | 'unexpected' | 'unavailable';

/** A refusal or a failure of the database, by kind. The interface maps `code` to a sentence from its catalog. */
export class DbError extends Error {
  readonly code: DbErrorCode;

  constructor(code: DbErrorCode) {
    // The database's own message is not carried along: it is for the server log of whoever catches the original.
    super(`database: ${code}`);
    this.name = 'DbError';
    this.code = code;
  }
}

// SQLSTATE of the refusals our functions raise (packages/db/migrations). A check violation means different things in
// different functions, so each wrapper says what it stands for.
const BY_STATE: Record<string, DbErrorCode> = {
  '42501': 'forbidden',
  '22023': 'invalid',
  '23505': 'conflict',
  P0002: 'not_found',
  // Something else depends on it: a dataset on a connection, a running import on a dataset.
  '55006': 'in_use',
  '23503': 'in_use',
  // PostgREST: the token is missing, malformed or expired.
  PGRST301: 'signed_out',
  PGRST302: 'signed_out',
  // An organization key that is not a live key (D-044), and one over its day's budget.
  '28000': 'signed_out',
  HK429: 'over_budget',
};

/**
 * The SQLSTATEs a wrapper reads, and nothing else. The key API passes one of these through to the command line, so its
 * wrappers read a refusal over HTTP as they read it from the database; any other state stays on the server.
 */
export const KNOWN_STATES: ReadonlySet<string> = new Set([...Object.keys(BY_STATE), '23514']);

/** A refusal's kind from its SQLSTATE. A check violation is whatever the wrapper says it stands for. */
export function refusalOf(state: string, checkViolation: DbErrorCode = 'invalid'): DbErrorCode {
  return state === '23514' ? checkViolation : (BY_STATE[state] ?? 'unavailable');
}

export async function call(client: RpcClient, fn: string, args?: Record<string, unknown>, checkViolation: DbErrorCode = 'invalid'): Promise<unknown> {
  let answer: { data: unknown; error: { code?: string; message?: string } | null };
  try {
    answer = await client.rpc(fn, args);
  } catch {
    throw new DbError('unavailable');
  }
  if (!answer.error) return answer.data;
  throw new DbError(refusalOf(answer.error.code ?? '', checkViolation));
}

export function shaped<Output>(schema: z.ZodType<Output, z.ZodTypeDef, unknown>, data: unknown): Output {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new DbError('unexpected');
  return parsed.data;
}

// The database writes timestamps with an offset; they are kept as the text it sent.
export const instant = z.string().min(1);
