/**
 * Typed wrappers around the `console_*` functions (docs/architecture/data-model.md, "What the console calls"). Each
 * one calls the database as the signed-in user, checks the shape of what comes back, and turns a refusal into a
 * `DbError` with a closed code. The database decides who may do what; nothing here does.
 */
import { ROLES, type Role } from '@hakemli/core';
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

const role = z.enum(ROLES);

export type Membership = { id: string; slug: string; name: string; role: Role };
export type Whoami = { userId: string; email: string | null; orgs: Membership[] };

const whoamiShape = z.object({
  user_id: z.string().uuid().nullable(),
  email: z.string().nullable(),
  orgs: z.array(z.object({ id: z.string().uuid(), slug: z.string().min(1), name: z.string(), role })),
});

/** The caller and the organizations they belong to, or null when nobody is signed in. */
export async function whoami(client: RpcClient): Promise<Whoami | null> {
  const data = shaped(whoamiShape, await call(client, 'console_whoami'));
  return data.user_id ? { userId: data.user_id, email: data.email, orgs: data.orgs } : null;
}

/** Turns the caller's open invitations and domain matches into memberships. Returns how many were joined. */
export async function claimMemberships(client: RpcClient): Promise<number> {
  return shaped(z.number().int().nonnegative(), await call(client, 'console_claim_memberships'));
}

export type Member = { userId: string; email: string; role: Role; joinedAt: string };

const memberShape = z.array(z.object({ user_id: z.string().uuid(), email: z.string(), role, joined_at: instant }));

/** The members of an organization, highest role first. Any member may ask. */
export async function listMembers(client: RpcClient, orgId: string): Promise<Member[]> {
  const rows = shaped(memberShape, await call(client, 'console_members', { p_org: orgId }));
  return rows.map((row) => ({ userId: row.user_id, email: row.email, role: row.role, joinedAt: row.joined_at }));
}

export type Invite = { email: string; role: Role; invitedAt: string; expiresAt: string };

const inviteShape = z.array(z.object({ email: z.string(), role, invited_at: instant, expires_at: instant }));

/** Invitations nobody has used yet, newest first. Admins and owners only. */
export async function listInvites(client: RpcClient, orgId: string): Promise<Invite[]> {
  const rows = shaped(inviteShape, await call(client, 'console_invites', { p_org: orgId }));
  return rows.map((row) => ({ email: row.email, role: row.role, invitedAt: row.invited_at, expiresAt: row.expires_at }));
}

/** Invites an address, or renews its invitation. `invalid`: a broken address or role. `conflict`: already a member. */
export async function inviteMember(client: RpcClient, orgId: string, email: string, as: Role): Promise<void> {
  await call(client, 'console_invite', { p_org: orgId, p_email: email, p_role: as });
}

/** Withdraws an open invitation. False when there was none. */
export async function revokeInvite(client: RpcClient, orgId: string, email: string): Promise<boolean> {
  return shaped(z.boolean(), await call(client, 'console_invite_revoke', { p_org: orgId, p_email: email }));
}

/** Changes a member's role. `last_owner`: the organization would be left without an owner. */
export async function setMemberRole(client: RpcClient, orgId: string, userId: string, to: Role): Promise<void> {
  await call(client, 'console_member_set_role', { p_org: orgId, p_user: userId, p_role: to }, 'last_owner');
}

/** Removes a member, or lets the caller leave. `last_owner`: the organization would be left without an owner. */
export async function removeMember(client: RpcClient, orgId: string, userId: string): Promise<void> {
  await call(client, 'console_member_remove', { p_org: orgId, p_user: userId }, 'last_owner');
}

/** True when the caller has already seen the console tutorial. */
export async function myTutorialSeen(client: RpcClient): Promise<boolean> {
  return shaped(z.boolean(), await call(client, 'console_my_tutorial_seen'));
}

/** Record that the caller has seen the console tutorial. Idempotent. */
export async function markTutorialSeen(client: RpcClient): Promise<void> {
  await call(client, 'console_tutorial_mark_seen');
}
