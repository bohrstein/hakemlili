/**
 * Typed wrappers around the `reviewer_*` functions: the reviewer app (D-046, docs/product/surfaces.md). Each calls the
 * database as the signed-in person; the database decides what is theirs.
 */
import { CONSENT_KINDS, EDUCATION_LEVELS, GENDERS, OCCUPATIONS, type ConsentKind, type ConsentRecord, type Profile } from '@hakemli/core';
import { z } from 'zod';
import { DbError, call, instant, shaped, type RpcClient } from './rpc';

/**
 * The caller as the reviewer app sees them. `email` is null until confirmed, and always for an anonymous session;
 * `ready` is an account with a whole profile and the current texts accepted (0021).
 */
export type ReviewerMe = { userId: string; email: string | null; anonymous: boolean; member: boolean; ready: boolean };

const meShape = z.object({ user_id: z.string().uuid(), email: z.string().nullable(), anonymous: z.boolean(), member: z.boolean(), ready: z.boolean() }).strict();

/** The caller, or null when nobody is signed in. */
export async function reviewerWhoami(client: RpcClient): Promise<ReviewerMe | null> {
  try {
    const data = shaped(meShape, await call(client, 'reviewer_whoami'));
    return { userId: data.user_id, email: data.email, anonymous: data.anonymous, member: data.member, ready: data.ready };
  } catch (error) {
    // The function refuses a caller without a session; for the app that is "nobody".
    if (error instanceof DbError && (error.code === 'forbidden' || error.code === 'signed_out')) return null;
    throw error;
  }
}

/** The caller's own profile (null until given), every acceptance they made, the current texts, and whether they are ready. */
export type ReviewerProfile = {
  profile: (Profile & { updatedAt: string }) | null;
  consents: ConsentRecord[];
  current: Record<ConsentKind, string>;
  deleteRequested: boolean;
  ready: boolean;
};

const profileShape = z
  .object({
    profile: z
      .object({
        birth_year: z.number().int(),
        gender: z.enum(GENDERS),
        city: z.string().regex(/^\d{2}$/),
        education: z.enum(EDUCATION_LEVELS),
        occupation: z.enum(OCCUPATIONS),
        updated_at: instant,
      })
      .strict()
      .nullable(),
    consents: z.array(z.object({ kind: z.enum(CONSENT_KINDS), version: z.string(), accepted_at: instant, withdrawn_at: instant.nullable() }).strict()),
    current: z.object({ terms: z.string(), privacy: z.string(), demographics: z.string() }).strict(),
    delete_requested: z.boolean(),
    ready: z.boolean(),
  })
  .strict();

/** Refuses an anonymous session or nobody (`forbidden`). */
export async function reviewerProfile(client: RpcClient): Promise<ReviewerProfile> {
  const data = shaped(profileShape, await call(client, 'reviewer_profile'));
  const p = data.profile;
  return {
    profile: p ? { birthYear: p.birth_year, gender: p.gender, city: p.city as Profile['city'], education: p.education, occupation: p.occupation, updatedAt: p.updated_at } : null,
    consents: data.consents.map((c) => ({ kind: c.kind, version: c.version, acceptedAt: c.accepted_at, withdrawnAt: c.withdrawn_at })),
    current: data.current,
    deleteRequested: data.delete_requested,
    ready: data.ready,
  };
}

/** Writes the whole profile. `forbidden` until the consent to the profile is live; `invalid` for a code outside the lists. */
export async function saveProfile(client: RpcClient, profile: Profile): Promise<void> {
  await call(client, 'reviewer_profile_save', {
    p_birth_year: profile.birthYear,
    p_gender: profile.gender,
    p_city: profile.city,
    p_education: profile.education,
    p_occupation: profile.occupation,
  });
}

/** Accepts the current version of a text; `invalid` for any other version. */
export async function acceptConsent(client: RpcClient, kind: ConsentKind, version: string): Promise<void> {
  await call(client, 'reviewer_consent_accept', { p_kind: kind, p_version: version });
}

/** Withdraws a text; withdrawing `demographics` deletes the profile. */
export async function withdrawConsent(client: RpcClient, kind: ConsentKind): Promise<void> {
  await call(client, 'reviewer_consent_withdraw', { p_kind: kind });
}

/** Asks for the account to be deleted. */
export async function requestDeletion(client: RpcClient): Promise<void> {
  await call(client, 'reviewer_request_delete');
}

export type MyPanel = { panel: string; org: string; code: string; state: 'requested' | 'active' | 'removed'; joinedAt: string };
export type JoinedPanel = { panel: string; org: string; code: string; state: 'requested' | 'active' | 'removed' };
export type ReviewerTask = {
  study: string;
  name: string;
  org: string;
  panel: string;
  done: number;
  left: number;
  secondsPerTask: number | null;
  /** The reward of one task in minor units, frozen with the study (0023); null for a study that pays nothing. */
  rewardMinor: number | null;
  currency: string | null;
};

const memberState = z.enum(['requested', 'active', 'removed']);

/** Joins the panel a code opens. `not_found` for any code that opens none now; `forbidden` without an account. */
export async function joinPanel(client: RpcClient, code: string): Promise<JoinedPanel> {
  return shaped(z.object({ panel: z.string(), org: z.string(), code: z.string(), state: memberState }).strict(), await call(client, 'reviewer_panel_join', { p_code: code }));
}

/** The caller's panels. */
export async function myPanels(client: RpcClient): Promise<MyPanel[]> {
  const rows = shaped(z.array(z.object({ panel: z.string(), org: z.string(), code: z.string(), state: memberState, joined_at: instant }).strict()), await call(client, 'reviewer_panels'));
  return rows.map((row) => ({ panel: row.panel, org: row.org, code: row.code, state: row.state, joinedAt: row.joined_at }));
}

const taskShape = z.array(
  z
    .object({
      study: z.string().uuid(),
      name: z.string(),
      org: z.string(),
      panel: z.string(),
      done: z.number().int().nonnegative(),
      left: z.number().int().nonnegative(),
      // Written by the spec when the study froze its estimate and reward (0023); text in JSON, as `#>>` gives it.
      seconds_per_task: z.union([z.string().regex(/^\d+$/), z.number().int()]).nullable(),
      reward_minor: z.union([z.string().regex(/^\d+$/), z.number().int()]).nullable(),
      currency: z.string().nullable(),
    })
    .strict(),
);

/** The published panel studies the caller may take, with the tasks left for them. */
export async function reviewerTasks(client: RpcClient): Promise<ReviewerTask[]> {
  const rows = shaped(taskShape, await call(client, 'reviewer_tasks'));
  return rows.map((row) => ({
    study: row.study,
    name: row.name,
    org: row.org,
    panel: row.panel,
    done: row.done,
    left: row.left,
    secondsPerTask: row.seconds_per_task === null ? null : Number(row.seconds_per_task),
    rewardMinor: row.reward_minor === null ? null : Number(row.reward_minor),
    currency: row.currency,
  }));
}

/** What the caller earned: totals by state in minor units, the next day something becomes payable, and a line per study. */
export type ReviewerEarnings = {
  currency: string;
  pending: number;
  payable: number;
  paid: number;
  nextPayableAt: string | null;
  studies: { study: string; name: string; org: string; answers: number; pending: number; payable: number; paid: number; void: number; lastAt: string }[];
};

const minor = z.number().int().nonnegative();
const earningsShape = z
  .object({
    currency: z.string(),
    pending: minor,
    payable: minor,
    paid: minor,
    next_payable_at: instant.nullable(),
    studies: z.array(
      z
        .object({ study: z.string().uuid(), name: z.string(), org: z.string(), answers: minor, pending: minor, payable: minor, paid: minor, void: minor, last_at: instant })
        .strict(),
    ),
  })
  .strict();

/** The caller's earnings; reading them matures what is due. */
export async function reviewerEarnings(client: RpcClient): Promise<ReviewerEarnings> {
  const data = shaped(earningsShape, await call(client, 'reviewer_earnings'));
  return {
    currency: data.currency,
    pending: data.pending,
    payable: data.payable,
    paid: data.paid,
    nextPayableAt: data.next_payable_at,
    studies: data.studies.map((row) => ({ study: row.study, name: row.name, org: row.org, answers: row.answers, pending: row.pending, payable: row.payable, paid: row.paid, void: row.void, lastAt: row.last_at })),
  };
}
