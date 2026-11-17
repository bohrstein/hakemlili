/**
 * Who gets into which console page, as pure decisions. The database enforces every one of these again; this is what
 * the pages ask so that a person is sent to the right place instead of being shown an empty or broken screen.
 */
import { hasRole, type Role } from '@hakemli/core';
import type { Membership, Whoami } from '@hakemli/db';

export type OrgAccess = { kind: 'signin' } | { kind: 'missing' } | { kind: 'ok'; me: Whoami; org: Membership };

/**
 * May this person open a page of the organization `slug` that asks for `min`? Not being a member and not having the
 * role get the same answer as a page that does not exist: we do not say which organizations there are.
 */
export function orgAccess(me: Whoami | null, slug: string, min: Role = 'viewer'): OrgAccess {
  if (!me) return { kind: 'signin' };
  const org = me.orgs.find((candidate) => candidate.slug === slug);
  if (!org || !hasRole(org.role, min)) return { kind: 'missing' };
  return { kind: 'ok', me, org };
}

/** The organization to open after sign-in: the one last worked in, when the person is still a member, else the first. */
export function preferredOrg(orgs: readonly Membership[], remembered: string | null | undefined): Membership | null {
  return orgs.find((org) => org.slug === remembered) ?? orgs[0] ?? null;
}

/** Two letters to stand for a person where there is no room for the address. */
export function initials(email: string | null | undefined): string {
  const name = (email ?? '').split('@')[0] ?? '';
  const parts = name.split(/[._+-]+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : name.slice(0, 2);
  return letters.toUpperCase() || '?';
}
