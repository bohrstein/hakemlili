/**
 * Typed wrappers around the `reviewer_*` functions: the reviewer app (D-046, docs/product/surfaces.md). Each calls the
 * database as the signed-in person; the database decides what is theirs.
 */
import { z } from 'zod';
import { DbError, call, shaped, type RpcClient } from './rpc';

/** The caller as the reviewer app sees them. `email` is null until confirmed, and always for an anonymous session. */
export type ReviewerMe = { userId: string; email: string | null; anonymous: boolean; member: boolean };

const meShape = z.object({ user_id: z.string().uuid(), email: z.string().nullable(), anonymous: z.boolean(), member: z.boolean() }).strict();

/** The caller, or null when nobody is signed in. */
export async function reviewerWhoami(client: RpcClient): Promise<ReviewerMe | null> {
  try {
    const data = shaped(meShape, await call(client, 'reviewer_whoami'));
    return { userId: data.user_id, email: data.email, anonymous: data.anonymous, member: data.member };
  } catch (error) {
    // The function refuses a caller without a session; for the app that is "nobody".
    if (error instanceof DbError && (error.code === 'forbidden' || error.code === 'signed_out')) return null;
    throw error;
  }
}
