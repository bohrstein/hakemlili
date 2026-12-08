/**
 * Typed wrappers around the console's panel functions (P1B-03, D-046). A panel's people are codes, never addresses: the
 * shapes here have no field for one.
 */
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export type PanelJoinMode = 'code' | 'request';
export type PanelSummary = { id: string; slug: string; name: string; joinMode: PanelJoinMode; createdAt: string; active: number; requested: number };
export type PanelMember = { code: string; state: 'requested' | 'active' | 'removed'; joinedAt: string };
export type PanelInvite = { id: string; prefix: string; code: string | null; uses: number; maxUses: number | null; expiresAt: string | null; revokedAt: string | null; createdAt: string };
export type PanelDetail = { id: string; orgId: string; slug: string; name: string; joinMode: PanelJoinMode; createdAt: string; members: PanelMember[]; invites: PanelInvite[] };

const joinMode = z.enum(['code', 'request']);
const count = z.number().int().nonnegative();

const summaryShape = z.array(
  z.object({ id: z.string().uuid(), slug: z.string(), name: z.string(), join_mode: joinMode, created_at: instant, active: count, requested: count }).strict(),
);

/** The organization's panels with how many people each has. Any member. */
export async function listPanels(client: RpcClient, orgId: string): Promise<PanelSummary[]> {
  const rows = shaped(summaryShape, await call(client, 'console_panels', { p_org: orgId }));
  return rows.map((row) => ({ id: row.id, slug: row.slug, name: row.name, joinMode: row.join_mode, createdAt: row.created_at, active: row.active, requested: row.requested }));
}

/** A new panel; its slug is folded from the name. Editors and up. */
export async function createPanel(client: RpcClient, orgId: string, input: { name: string; joinMode: PanelJoinMode }): Promise<{ id: string; slug: string }> {
  return shaped(z.object({ id: z.string().uuid(), slug: z.string() }).strict(), await call(client, 'console_panel_create', { p_org: orgId, p_name: input.name, p_join_mode: input.joinMode }));
}

const detailShape = z
  .object({
    panel: z.object({ id: z.string().uuid(), org_id: z.string().uuid(), slug: z.string(), name: z.string(), join_mode: joinMode, created_at: instant }).strict(),
    members: z.array(z.object({ code: z.string().regex(/^R-[2-9A-HJ-NP-Z]{4}$/), state: z.enum(['requested', 'active', 'removed']), joined_at: instant }).strict()),
    invites: z.array(
      z
        .object({
          id: z.string().uuid(),
          prefix: z.string(),
          code: z.string().regex(/^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/).nullable(),
          uses: count,
          max_uses: z.number().int().positive().nullable(),
          expires_at: instant.nullable(),
          revoked_at: instant.nullable(),
          created_at: instant,
        })
        .strict(),
    ),
  })
  .strict();

/** A panel with its people by code and its codes by prefix. Any member of its organization. */
export async function getPanel(client: RpcClient, panelId: string): Promise<PanelDetail> {
  const data = shaped(detailShape, await call(client, 'console_panel', { p_id: panelId }));
  return {
    id: data.panel.id,
    orgId: data.panel.org_id,
    slug: data.panel.slug,
    name: data.panel.name,
    joinMode: data.panel.join_mode,
    createdAt: data.panel.created_at,
    members: data.members.map((m) => ({ code: m.code, state: m.state, joinedAt: m.joined_at })),
    invites: data.invites.map((i) => ({ id: i.id, prefix: i.prefix, code: i.code, uses: i.uses, maxUses: i.max_uses, expiresAt: i.expires_at, revokedAt: i.revoked_at, createdAt: i.created_at })),
  };
}

/** A new code for a panel, shown once. Editors and up. Null limits mean none. */
export async function createPanelInvite(client: RpcClient, panelId: string, limits: { maxUses: number | null; days: number | null }): Promise<{ id: string; code: string }> {
  return shaped(
    z.object({ id: z.string().uuid(), code: z.string().regex(/^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/) }).strict(),
    await call(client, 'console_panel_invite_create', { p_panel: panelId, p_max_uses: limits.maxUses, p_days: limits.days }),
  );
}

/** A code stops working at once. Editors and up. */
export async function revokePanelInvite(client: RpcClient, inviteId: string): Promise<void> {
  await call(client, 'console_panel_invite_revoke', { p_invite: inviteId });
}

/** Takes a person out of a panel by their code. Editors and up; `not_found` for a code that is not in it. */
export async function removePanelMember(client: RpcClient, panelId: string, code: string): Promise<void> {
  await call(client, 'console_panel_member_remove', { p_panel: panelId, p_code: code });
}
