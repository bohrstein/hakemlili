import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import type { Role } from '@hakemli/core';
import { DbError, whoami, type Membership, type Whoami } from '@hakemli/db';
import { orgAccess } from '@/lib/access';
import { AUTH_CONFIGURED } from '@/lib/env';
import { orgPath } from '@/lib/paths';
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
