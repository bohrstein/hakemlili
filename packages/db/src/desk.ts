/**
 * Typed wrappers around the desk functions of migration 0007 (docs/product/studies.md, "Response mode", "Groups").
 * For takers of a study: in Phase 1a, the members of its organization.
 *
 * What comes back never names a variant, a case, an item or a hidden field: a task is its slots, their parts and
 * the fields the form shows. Codes: `forbidden` (not a taker, or the task was not issued to the caller), `invalid`
 * (answers that break the form, a group where there are none), `in_use` (the study is not open for this, the group is
 * taken, or the decision is someone else's), `not_found` (no such group).
 */
import { z } from 'zod';
import { ITEM_SLOTS, STORAGE_PROVIDERS, type Answers, type FormDefinition, type ItemSlot, type Layout } from '@hakemli/core';
import type { MediaGrant } from './connections';
import { call, instant, shaped, type RpcClient } from './rpc';

/**
 * One part of a slot, an input or the reference. A file has a `key` and `source`, the connection it is in: one task may
 * show files of two buckets, even with the same key (D-040). The id is opaque; it tells nothing the link's address does not.
 */
export type DeskPart = { modality: 'text' | 'image' | 'audio' | 'video'; key?: string; source?: string; text?: string; format?: 'plain' | 'markdown' | 'code'; mime?: string; role?: string };

export type DeskQueueTask = {
  task: string;
  seq: number;
  /** The task's place in its group; null without groups. */
  position: number | null;
  layout: Layout;
  /** The slots as shown to the caller, in order (`a`, `ab` or `ba`, a set's letters shuffled); chosen by the database at random. */
  presented: string;
  items: { slot: ItemSlot; parts: DeskPart[]; fields: Record<string, unknown> }[];
  inputs: DeskPart[];
  reference: DeskPart | null;
  /** The caller's answers in independent mode; the live decision in shared mode. */
  answers: Answers | null;
  /** Shared mode: whether the live decision is the caller's. Null in independent mode. */
  decidedByMe: boolean | null;
};

const part = z
  .object({
    modality: z.enum(['text', 'image', 'audio', 'video']),
    key: z.string().optional(),
    source: z.string().uuid().optional(),
    text: z.string().optional(),
    format: z.enum(['plain', 'markdown', 'code']).optional(),
    mime: z.string().optional(),
    role: z.string().optional(),
  })
  .strict();

const answers = z.record(z.union([z.string(), z.number(), z.array(z.string())]));

const taskShape = z
  .object({
    task: z.string().uuid(),
    seq: z.number().int(),
    position: z.number().int().nullable(),
    layout: z.enum(['single', 'pair', 'set']),
    presented: z.string().regex(/^(a|ab|ba|[a-h]{3,8})$/),
    items: z.array(z.object({ slot: z.enum(ITEM_SLOTS), parts: z.array(part), fields: z.record(z.unknown()) }).strict()),
    inputs: z.array(part),
    reference: part.nullable(),
    answers: answers.nullable(),
    decided_by_me: z.boolean().nullable(),
  })
  .strict();

/** The caller's tasks after a place (a position in a group, a seq without one), at most `limit` (1 to 50). */
export async function deskQueue(client: RpcClient, studyId: string, page: { group?: number | null; after?: number; limit?: number } = {}): Promise<DeskQueueTask[]> {
  const rows = shaped(z.array(taskShape), await call(client, 'desk_queue', { p_study: studyId, p_group: page.group ?? null, p_after: page.after ?? 0, p_limit: page.limit ?? 20 }));
  return rows.map(({ decided_by_me, ...task }) => ({ ...task, decidedByMe: decided_by_me }));
}

export type DeskHolder = { email: string; me: boolean; done?: number; since?: string };
export type DeskGroup = {
  number: number;
  size: number;
  mine: boolean;
  doneByMe: number;
  decided: number | null;
  holders: DeskHolder[];
  /**
   * One per position, in order: null while undecided, else the answer to the form's first question (true when that one
   * was left out). Independent mode: the caller's own answers only. Shared mode: the live decisions.
   */
  cells: unknown[];
  /** When the caller last answered a task of the group. */
  myLastAt: string | null;
};
export type DeskBoard = {
  study: { id: string; slug: string; name: string; status: 'published' | 'paused' | 'closed'; layout: Layout; responseMode: 'independent' | 'shared'; responsesPerTask: number; tasks: number; grouped: boolean };
  form: FormDefinition;
  /** The labels of the fields the desk shows, in the form's order. */
  fields: { key: string; label: string }[];
  mine: { done: number; issued: number };
  /** Shared mode: tasks with a live decision. */
  decided: number | null;
  groups: DeskGroup[];
};

const count = z.coerce.number().int();

const boardShape = z.object({
  study: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    status: z.enum(['published', 'paused', 'closed']),
    layout: z.enum(['single', 'pair', 'set']),
    response_mode: z.enum(['independent', 'shared']),
    responses_per_task: z.number().int(),
    tasks: z.number().int(),
    grouped: z.boolean(),
  }),
  form: z.record(z.unknown()),
  fields: z.array(z.object({ key: z.string(), label: z.string() })),
  mine: z.object({ done: count, issued: count }),
  decided: count.nullable(),
  groups: z.array(
    z.object({
      number: z.number().int(),
      size: z.number().int(),
      mine: z.boolean(),
      done_by_me: count,
      decided: count.nullable(),
      holders: z.array(z.object({ email: z.string(), me: z.boolean(), done: count.optional(), since: instant.optional() })),
      cells: z.array(z.unknown()),
      my_last_at: instant.nullable(),
    }),
  ),
});

/** The board of a study: its groups, how far each is, who holds what. */
export async function deskBoard(client: RpcClient, studyId: string): Promise<DeskBoard> {
  const board = shaped(boardShape, await call(client, 'desk_board', { p_study: studyId }));
  return {
    study: {
      id: board.study.id,
      slug: board.study.slug,
      name: board.study.name,
      status: board.study.status,
      layout: board.study.layout,
      responseMode: board.study.response_mode,
      responsesPerTask: board.study.responses_per_task,
      tasks: board.study.tasks,
      grouped: board.study.grouped,
    },
    // Checked by the database's own rules when the study was saved (0006), the shape core's `parseForm` gives.
    form: board.form as FormDefinition,
    fields: board.fields,
    mine: board.mine,
    decided: board.decided,
    groups: board.groups.map((g) => ({
      number: g.number,
      size: g.size,
      mine: g.mine,
      doneByMe: g.done_by_me,
      decided: g.decided,
      holders: g.holders,
      cells: g.cells,
      myLastAt: g.my_last_at,
    })),
  };
}

/** Takes a group (or, without one, continues the caller's or takes the first free one). Null when none is free. */
export async function claimGroup(client: RpcClient, studyId: string, group?: number): Promise<number | null> {
  return shaped(z.number().int().nullable(), await call(client, 'desk_claim', { p_study: studyId, p_group: group ?? null }));
}

/** Gives a group back; the caller's answers stay. */
export async function releaseGroup(client: RpcClient, studyId: string, group: number): Promise<void> {
  await call(client, 'desk_release', { p_study: studyId, p_group: group });
}

/** Answers a task issued to the caller. The database measures the time and checks the answers against the form. */
export async function submitAnswers(client: RpcClient, taskId: string, given: Answers, clientInfo: Record<string, unknown> = {}): Promise<{ response: string; durationMs: number }> {
  const answer = shaped(z.object({ response: z.string().uuid(), duration_ms: z.number().int() }), await call(client, 'desk_submit', { p_task: taskId, p_answers: given, p_client: clientInfo }));
  return { response: answer.response, durationMs: answer.duration_ms };
}

/** Takes back the caller's answer (in shared mode, only their own live decision). */
export async function undoAnswer(client: RpcClient, taskId: string): Promise<void> {
  await call(client, 'desk_undo', { p_task: taskId });
}

const grantShape = z
  .object({
    connection: z.object({ id: z.string().uuid(), provider: z.enum(STORAGE_PROVIDERS), bucket: z.string(), region: z.string().nullable(), prefix: z.string(), role_arn: z.string().nullable(), external_id: z.string() }),
    keys: z.array(z.string()),
  })
  .nullable();

/**
 * May the caller read this key for this task, in `source` when given? The connection of the part to sign with and the
 * key, or no key; null without access. Two parts of the task with the same key in two connections need `source`.
 * The shape of the console's `mediaGrant`, so the media route signs both the same way.
 */
export async function deskMediaGrant(client: RpcClient, taskId: string, key: string, source?: string | null): Promise<MediaGrant | null> {
  const grant = shaped(grantShape, await call(client, 'desk_media_grant', { p_task: taskId, p_key: key, p_source: source ?? null }));
  if (!grant) return null;
  const { connection } = grant;
  return {
    connection: { id: connection.id, provider: connection.provider, bucket: connection.bucket, region: connection.region, prefix: connection.prefix, roleArn: connection.role_arn, externalId: connection.external_id },
    keys: grant.keys,
  };
}

/**
 * The media route's grant for a task: the keys among these that the desk shows of the task, all in one connection
 * (`source` when given, else the first granted key's), since one grant signs with one connection. A key in another
 * connection is left out, as a key the desk does not show is. One question per key (at most a hundred, the route's
 * limit); null when the caller may read nothing of the task.
 */
export async function deskMediaGrants(client: RpcClient, taskId: string, keys: readonly string[], source?: string | null): Promise<MediaGrant | null> {
  let grant: MediaGrant | null = null;
  const allowed: string[] = [];
  for (const key of new Set(keys)) {
    const one = await deskMediaGrant(client, taskId, key, source);
    if (!one) return null;
    if (one.keys.length === 0) {
      grant ??= one;
      continue;
    }
    if (allowed.length === 0) grant = one;
    else if (grant?.connection.id !== one.connection.id) continue;
    allowed.push(...one.keys);
  }
  return grant ? { connection: grant.connection, keys: allowed } : null;
}
