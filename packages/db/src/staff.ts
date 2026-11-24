/**
 * Typed wrappers around the functions our own staff call on /ops (P1B-04, D-046): the quality queue and the requests
 * to join a panel that asks for approval. Every one is refused to anyone who is not on our staff list.
 */
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export type QualityKind = 'too_fast' | 'same_side';
export type QualityFlag = {
  id: string;
  kind: QualityKind;
  /** The signal's numbers: `duration_ms` and `floor_ms` for too fast; `of`, `left` and `right` for the same side. */
  detail: Record<string, number>;
  createdAt: string;
  study: string;
  org: string;
  /** The reviewer's address, or `anonymous` for a visitor of a link. */
  reviewer: string;
  durationMs: number;
  earningMinor: number | null;
};
export type PanelRequest = {
  panelId: string;
  panelName: string;
  org: string;
  code: string;
  joinedAt: string;
  reviewer: string;
  ready: boolean;
  age: string | null;
  gender: string | null;
  city: string | null;
};

/** Whether the caller is on our staff list. Anyone signed in. */
export async function staffWhoami(client: RpcClient): Promise<{ staff: boolean }> {
  return shaped(z.object({ staff: z.boolean() }).strict(), await call(client, 'staff_whoami', {}));
}

const flagShape = z.array(
  z
    .object({
      id: z.string().uuid(),
      kind: z.enum(['too_fast', 'same_side']),
      detail: z.record(z.string(), z.number()),
      created_at: instant,
      study: z.string(),
      org: z.string(),
      reviewer: z.string(),
      duration_ms: z.number().int().nonnegative(),
      earning_minor: z.number().int().nonnegative().nullable(),
    })
    .strict(),
);

/** The open flags, oldest first. Staff only. */
export async function qualityQueue(client: RpcClient): Promise<QualityFlag[]> {
  const rows = shaped(flagShape, await call(client, 'staff_quality_queue', {}));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    detail: r.detail,
    createdAt: r.created_at,
    study: r.study,
    org: r.org,
    reviewer: r.reviewer,
    durationMs: r.duration_ms,
    earningMinor: r.earning_minor,
  }));
}

/** Decides an open flag: `confirmed` voids the answer's earning, `dismissed` lets it mature. Staff only. */
export async function decideFlag(client: RpcClient, flagId: string, decision: 'confirmed' | 'dismissed'): Promise<void> {
  await call(client, 'staff_quality_decide', { p_event: flagId, p_decision: decision });
}

const requestShape = z.array(
  z
    .object({
      panel: z.string().uuid(),
      panel_name: z.string(),
      org: z.string(),
      code: z.string().regex(/^R-[2-9A-HJ-NP-Z]{4}$/),
      joined_at: instant,
      reviewer: z.string(),
      ready: z.boolean(),
      age: z.string().nullable(),
      gender: z.string().nullable(),
      city: z.string().nullable(),
    })
    .strict(),
);

/** The people waiting to join a panel that asks for approval, oldest first. Staff only. */
export async function panelRequests(client: RpcClient): Promise<PanelRequest[]> {
  const rows = shaped(requestShape, await call(client, 'staff_panel_requests', {}));
  return rows.map((r) => ({
    panelId: r.panel,
    panelName: r.panel_name,
    org: r.org,
    code: r.code,
    joinedAt: r.joined_at,
    reviewer: r.reviewer,
    ready: r.ready,
    age: r.age,
    gender: r.gender,
    city: r.city,
  }));
}

/** Lets a waiting person into a panel, or keeps them out. Staff only; `not_found` when nobody waits under the code. */
export async function decidePanelRequest(client: RpcClient, panelId: string, code: string, decision: 'approve' | 'reject'): Promise<void> {
  await call(client, 'staff_panel_decide', { p_panel: panelId, p_code: code, p_decision: decision });
}
