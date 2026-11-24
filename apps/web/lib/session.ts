import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import type { Role } from '@hakemli/core';
import { DbError, reviewerWhoami, staffWhoami, whoami, type Membership, type ReviewerMe, type Whoami } from '@hakemli/db';
import { orgAccess } from '@/lib/access';
import { AUTH_CONFIGURED } from '@/lib/env';
import { REVIEWER_SIGN_IN, orgPath } from '@/lib/paths';
import { serverSupabase } from '@/lib/supabase/server';

/** The signed-in person and their organizations, asked once per request. Null when nobody is signed in. */
export const currentUser = cache(async (): Promise<Whoami | null> => {
  if (!AUTH_CONFIGURED) return null;
  try {
    return await whoami(await serverSupabase());
  } catch (error) {
    if (error instanceof DbError && error.code === 'signed_out') return null;
    throw error;
  }
});

const signIn = (next?: string): never => redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login');

/** The signed-in person, or a trip to the sign-in page that comes back to `next`. */
export async function requireUser(next?: string): Promise<Whoami> {
  return (await currentUser()) ?? signIn(next);
}

/**
 * The person and their membership of the organization `slug`, for a page that needs at least the role `min`.
 * Anyone else gets the sign-in page or a 404 (docs/product/surfaces.md).
 */
export async function requireOrg(slug: string, { min = 'viewer', next }: { min?: Role; next?: string } = {}): Promise<{ me: Whoami; org: Membership }> {
  const access = orgAccess(await currentUser(), slug, min);
  if (access.kind === 'signin') return signIn(next ?? orgPath(slug));
  if (access.kind === 'missing') return notFound();
  return { me: access.me, org: access.org };
}

/** The signed-in person as the reviewer app sees them, asked once per request. Null when nobody is signed in. */
export const currentReviewer = cache(async (): Promise<ReviewerMe | null> => {
  if (!AUTH_CONFIGURED) return null;
  return reviewerWhoami(await serverSupabase());
});

/**
 * A person with an account, for a page of the reviewer app. Nobody signed in, and an anonymous session of a public test,
 * go to the reviewer door: an anonymous session has no account to show (D-046).
 */
export async function requireReviewer(next?: string): Promise<ReviewerMe> {
  const me = await currentReviewer();
  if (me && !me.anonymous) return me;
  return redirect(next ? `${REVIEWER_SIGN_IN}?next=${encodeURIComponent(next)}` : REVIEWER_SIGN_IN);
}

/**
 * One of our own staff, for a page of /ops (P1B-04). Nobody signed in goes to sign in; anyone else signed in gets a 404,
 * as for an organization they are not in: /ops does not say it exists.
 */
export async function requireStaff(next?: string): Promise<Whoami> {
  const me = await requireUser(next);
  const { staff } = await staffWhoami(await serverSupabase());
  return staff ? me : notFound();
}
