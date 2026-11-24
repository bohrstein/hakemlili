/**
 * Typed wrappers around a study's public links (P1B-12, D-046): the console makes and revokes tokens; a visitor peeks at
 * what a token opens, opens it (with an account or as an anonymous session) and may say an age range and a gender.
 */
import { AGE_BANDS, GENDERS, type AgeBand, type Gender } from '@hakemli/core';
import { z } from 'zod';
import { call, instant, shaped, type RpcClient } from './rpc';

export type LinkPeek = { study: string; name: string; org: string; tasks: number | null; secondsPerTask: number | null; cap: number | null };

const peekShape = z
  .object({
    study: z.string().uuid(),
    name: z.string(),
    org: z.string(),
    tasks: z.number().int().nonnegative().nullable(),
    seconds_per_task: z.string().regex(/^\d+$/).nullable(),
    cap: z.number().int().positive().nullable(),
  })
  .strict();

/** What a live token opens, or null for every token that opens nothing. Needs no session. */
export async function peekLink(client: RpcClient, token: string): Promise<LinkPeek | null> {
  const data = shaped(peekShape.nullable(), await call(client, 'desk_link_peek', { p_token: token }));
  if (!data) return null;
  return { study: data.study, name: data.name, org: data.org, tasks: data.tasks, secondsPerTask: data.seconds_per_task === null ? null : Number(data.seconds_per_task), cap: data.cap };
}

export type OpenedLink = { study: string; anonymous: boolean; traits: boolean };

/** Opens a token for the caller (an account or an anonymous session). `not_found` for any token that opens nothing. */
export async function openLink(client: RpcClient, token: string): Promise<OpenedLink> {
  return shaped(z.object({ study: z.string().uuid(), anonymous: z.boolean(), traits: z.boolean() }).strict(), await call(client, 'desk_link_open', { p_token: token }));
}

/** An anonymous visitor's age range and gender, each optional. */
export async function setLinkTraits(client: RpcClient, studyId: string, traits: { age: AgeBand | null; gender: Gender | null }): Promise<void> {
  await call(client, 'desk_link_traits', { p_study: studyId, p_age: traits.age, p_gender: traits.gender });
}

export type StudyLink = { id: string; prefix: string; cap: number | null; revokedAt: string | null; createdAt: string; visitors: number };

/** A new token for a study open to a link, shown once. Editors and up. */
export async function createStudyLink(client: RpcClient, studyId: string, cap: number | null): Promise<{ id: string; token: string }> {
  return shaped(z.object({ id: z.string().uuid(), token: z.string().regex(/^[2-9a-hj-np-z]{32}$/) }).strict(), await call(client, 'console_study_link_create', { p_study: studyId, p_cap: cap }));
}

export async function revokeStudyLink(client: RpcClient, linkId: string): Promise<void> {
  await call(client, 'console_study_link_revoke', { p_link: linkId });
}

/** A study's links with how many people opened each. Any member. */
export async function listStudyLinks(client: RpcClient, studyId: string): Promise<StudyLink[]> {
  const rows = shaped(
    z.array(
      z
        .object({ id: z.string().uuid(), prefix: z.string(), cap: z.number().int().positive().nullable(), revoked_at: instant.nullable(), created_at: instant, visitors: z.number().int().nonnegative() })
        .strict(),
    ),
    await call(client, 'console_study_links', { p_study: studyId }),
  );
  return rows.map((row) => ({ id: row.id, prefix: row.prefix, cap: row.cap, revokedAt: row.revoked_at, createdAt: row.created_at, visitors: row.visitors }));
}

export const LINK_AGE_BANDS = AGE_BANDS;
export const LINK_GENDERS = GENDERS;
