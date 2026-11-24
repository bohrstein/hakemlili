import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { applyMigrations } from '../../test/migrate';
import { PACKAGE_DIR } from '../../test/scratch';
import { seed, type SeedSummary } from '../seed';

// `pnpm local:seed` runs on a laptop's stack, where nothing rolls back. Here it runs once on a database of its own in the
// scratch cluster (never the shared one: it opens the sign-up switches and commits), so a migration that breaks it is
// caught by the gate.
const NAME = 'hakemli_seed_test';

let admin: pg.Client;
let db: pg.Client;
let summary: SeedSummary;

beforeAll(async () => {
  const base = new URL(inject('dbUrl'));
  const maintenance = new URL(base);
  maintenance.pathname = '/postgres';
  const own = new URL(base);
  own.pathname = `/${NAME}`;
  admin = new pg.Client({ connectionString: maintenance.toString() });
  await admin.connect();
  await admin.query(`drop database if exists ${NAME} with (force)`);
  await admin.query(`create database ${NAME}`);
  db = new pg.Client({ connectionString: own.toString() });
  await db.connect();
  await db.query(readFileSync(join(PACKAGE_DIR, 'test', 'auth-shim.sql'), 'utf8'));
  await applyMigrations(db);
  const quiet = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    summary = await seed(db);
  } finally {
    quiet.mockRestore();
  }
}, 60_000);

afterAll(async () => {
  await db?.end();
  await admin?.query(`drop database if exists ${NAME} with (force)`);
  await admin?.end();
});

const rows = async <T = Record<string, unknown>>(text: string) => (await db.query(text)).rows as T[];

describe('the seed', () => {
  it('names what a person needs to start: the people, both panels\' codes and the open link', () => {
    expect(summary.already).toBe(false);
    expect(summary.people.map((p) => p.email)).toEqual(expect.arrayContaining(['owner@example.com', 'editor@example.com', 'ekip@example.com', 'reviewer01@example.com']));
    expect(summary.panels.map((p) => p.mode)).toEqual(['code', 'request']);
    expect(summary.panels.every((p) => /^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/.test(p.code))).toBe(true);
    expect(summary.link?.token).toMatch(/^[2-9a-hj-np-z]{32}$/);
  });

  it('has a study in every state and for every audience', async () => {
    const studies = await rows<{ status: string; kind: string }>(`select status, audience ->> 'kind' as kind from public.studies`);
    expect(new Set(studies.map((s) => s.status))).toEqual(new Set(['draft', 'published', 'paused', 'closed']));
    expect(new Set(studies.map((s) => s.kind))).toEqual(new Set(['internal', 'panel', 'link']));
  });

  it('has a panel with its people, and one with requests waiting for staff', async () => {
    expect(await rows(`select p.name, m.state, count(*)::int as n from public.panels p join public.panel_members m on m.panel_id = p.id group by 1, 2 order by 1`)).toEqual([
      { name: 'Ankara paneli', state: 'requested', n: 3 },
      { name: 'İzmir paneli', state: 'active', n: 21 },
    ]);
  });

  it('leaves flags in every state and earnings in every state', async () => {
    expect(await rows(`select kind, state, count(*)::int as n from public.quality_events group by 1, 2 order by 1, 2`)).toEqual([
      { kind: 'same_side', state: 'open', n: 1 },
      { kind: 'too_fast', state: 'confirmed', n: 1 },
      { kind: 'too_fast', state: 'dismissed', n: 1 },
      { kind: 'too_fast', state: 'open', n: 1 },
    ]);
    expect(await rows(`select state, void_reason, count(*) filter (where payable_at <= now())::int as due from public.earnings group by 1, 2 order by 1`)).toEqual([
      { state: 'pending', void_reason: null, due: expect.any(Number) },
      { state: 'void', void_reason: 'quality', due: expect.any(Number) },
    ]);
    // Some earnings are past their seven days and become payable when read; some are not.
    const [pending] = await rows<{ due: number; waiting: number }>(
      `select count(*) filter (where payable_at <= now())::int as due, count(*) filter (where payable_at > now())::int as waiting from public.earnings where state = 'pending'`,
    );
    expect(pending!.due).toBeGreaterThan(0);
    expect(pending!.waiting).toBeGreaterThan(0);
  });

  it('has results by age and gender with groups of five people or more, and groups too small to show', async () => {
    const byAge = await rows<{ age: string; people: number }>(
      `select s.age, count(distinct r.user_id)::int as people from public.response_segments s join public.responses r on r.id = s.response_id
       where s.participant = 'reviewer' and s.age is not null group by 1 order by 1`,
    );
    const people = Object.fromEntries(byAge.map((row) => [row.age, row.people]));
    expect(people['25-34']).toBeGreaterThanOrEqual(5);
    expect(people['35-44']).toBeGreaterThanOrEqual(5);
    expect(people['18-24']).toBeLessThan(5);
    expect(people['45-54']).toBeLessThan(5);
    // Every kind of participant answers: members, reviewers with an account, visitors with none.
    expect((await rows<{ participant: string }>(`select distinct participant from public.response_segments order by 1`)).map((r) => r.participant)).toEqual(['anonymous', 'member', 'reviewer']);
    // A visitor who gave no age or gender is in the data too.
    const [blank] = await rows<{ n: number }>(`select count(*)::int as n from public.response_segments where participant = 'anonymous' and age is null`);
    expect(blank!.n).toBeGreaterThan(0);
  });

  it('has reviewers at every point of the way in', async () => {
    const ready = await rows<{ email: string; ready: boolean }>(
      `select u.email, private.reviewer_ready(u.id) as ready from auth.users u where u.email like '%reviewer%@example.com' order by u.email`,
    );
    const byEmail = Object.fromEntries(ready.map((r) => [r.email, r.ready]));
    expect(byEmail['reviewer01@example.com']).toBe(true);
    expect(byEmail['reviewer20@example.com']).toBe(true);
    expect(byEmail['new.reviewer@example.com']).toBe(false);
    expect(byEmail['consented.reviewer@example.com']).toBe(false);
    expect(byEmail['withdrawn.reviewer@example.com']).toBe(false);
  });

  it('is for a stack that has none yet: run again, it changes nothing', async () => {
    const before = await rows(`select (select count(*) from public.responses)::int as responses, (select count(*) from auth.users)::int as users, (select count(*) from public.studies)::int as studies`);
    const quiet = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    let again: SeedSummary;
    try {
      again = await seed(db);
    } finally {
      quiet.mockRestore();
    }
    expect(again.already).toBe(true);
    expect(await rows(`select (select count(*) from public.responses)::int as responses, (select count(*) from auth.users)::int as users, (select count(*) from public.studies)::int as studies`)).toEqual(before);
  });
});
