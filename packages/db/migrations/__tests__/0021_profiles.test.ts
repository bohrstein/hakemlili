import { CONSENT_KINDS, CURRENT_CONSENTS, EDUCATION_LEVELS, GENDERS, OCCUPATIONS, PROVINCE_CODES } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const INVALID = '22023';
const YEAR = new Date().getUTCFullYear();

/** A reviewer with an account, signed up at the reviewer door and confirmed. */
async function reviewer(t: Tx, email = 'me@example.com'): Promise<Person> {
  await t.setting('reviewer_signup', 'open');
  const person = await t.signUpReviewer(email);
  await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id]);
  return person;
}

const acceptAll = async (t: Tx) => {
  for (const kind of CONSENT_KINDS) await t.rows(`select public.reviewer_consent_accept($1, $2)`, [kind, CURRENT_CONSENTS[kind]]);
};
const save = (t: Tx, year = 1990, gender = 'female', city = '35', education = 'bachelor', occupation = 'design') =>
  t.errorOf(`select public.reviewer_profile_save($1, $2, $3, $4, $5)`, [year, gender, city, education, occupation]);
const ready = (t: Tx) => t.value<boolean>(`select (public.reviewer_profile() ->> 'ready')::boolean`);

/** The quoted values of a column's check constraint. */
async function checkValues(t: Tx, table: string, column: string): Promise<string[]> {
  const defs = await t.rows<{ def: string }>(
    `select pg_get_constraintdef(c.oid) as def from pg_constraint c where c.conrelid = $1::regclass and c.contype = 'c'`,
    [`public.${table}`],
  );
  const def = defs.map((d) => d.def).find((d) => d.includes(`${column} =`) || d.includes(`(${column} = `) || d.includes(`${column})::text = ANY`)) ?? '';
  return [...def.matchAll(/'([^']+)'::text/g)].map((m) => m[1] ?? '');
}

describe('the lists, in core and here', () => {
  it('are the same codes for gender, education and occupation, and the same current texts', () =>
    inTx(async (t) => {
      expect((await checkValues(t, 'reviewer_profiles', 'gender')).sort()).toEqual([...GENDERS].sort());
      expect((await checkValues(t, 'reviewer_profiles', 'education')).sort()).toEqual([...EDUCATION_LEVELS].sort());
      expect((await checkValues(t, 'reviewer_profiles', 'occupation')).sort()).toEqual([...OCCUPATIONS].sort());
      const current = await t.rows<{ kind: string; version: string }>(`select * from private.current_consents()`);
      expect(Object.fromEntries(current.map((c) => [c.kind, c.version]))).toEqual(CURRENT_CONSENTS);
    }));

  it('take every province code and nothing else', () =>
    inTx(async (t) => {
      const person = await t.person('me@example.com');
      for (const city of PROVINCE_CODES) {
        expect(await t.errorOf(`insert into public.reviewer_profiles (user_id, birth_year, gender, city, education, occupation) values ($1, 1990, 'male', $2, 'primary', 'other') on conflict (user_id) do update set city = excluded.city`, [person.id, city]), city).toBeNull();
      }
      for (const city of ['00', '82', '6', '1a', '']) {
        expect(await t.errorOf(`update public.reviewer_profiles set city = $2 where user_id = $1`, [person.id, city]), city).toBe('23514');
      }
    }));
});

describe('becoming ready', () => {
  it('takes an account, the current texts and a whole profile, in that order', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      expect(await ready(t)).toBe(false);
      // The profile is never kept without the consent to it.
      expect(await save(t)).toBe(DENIED);
      await acceptAll(t);
      expect(await ready(t)).toBe(false);
      expect(await save(t)).toBeNull();
      expect(await ready(t)).toBe(true);
      expect(await t.value(`select (public.reviewer_whoami() ->> 'ready')::boolean`)).toBe(true);
      const profile = await t.value<{ profile: Record<string, unknown>; current: Record<string, string> }>(`select public.reviewer_profile()`);
      expect(profile.profile).toMatchObject({ birth_year: 1990, gender: 'female', city: '35', education: 'bachelor', occupation: 'design' });
      expect(profile.current).toEqual(CURRENT_CONSENTS);
    }));

  it('refuses a minor, someone over a hundred, and a code outside the lists, and keeps the old profile', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      await acceptAll(t);
      expect(await save(t, YEAR - 17)).toBe(INVALID);
      expect(await save(t, YEAR - 101)).toBe(INVALID);
      expect(await save(t, YEAR - 18)).toBeNull();
      expect(await save(t, 1990, 'unknown')).toBe(INVALID);
      expect(await save(t, 1990, 'male', '82')).toBe(INVALID);
      expect(await save(t, 1990, 'male', '35', 'phd')).toBe(INVALID);
      expect(await save(t, 1990, 'male', '35', 'master', 'astronaut')).toBe(INVALID);
      expect(await save(t, null as unknown as number)).toBe(INVALID);
      expect(await t.value(`select birth_year from public.reviewer_profiles`)).toBe(YEAR - 18);
    }));

  it('accepts only the text the page was given in its current version, and once', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      expect(await t.errorOf(`select public.reviewer_consent_accept('terms', 'draft-0')`)).toBe(INVALID);
      expect(await t.errorOf(`select public.reviewer_consent_accept('marketing', 'draft-1')`)).toBe(INVALID);
      await acceptAll(t);
      await acceptAll(t);
      expect(await t.count('public.consents')).toBe(CONSENT_KINDS.length);
    }));

  it('is undone by withdrawing a text; withdrawing the consent to the profile deletes the profile', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      await acceptAll(t);
      await save(t);
      await t.rows(`select public.reviewer_consent_withdraw('terms')`);
      expect(await ready(t)).toBe(false);
      expect(await t.count('public.reviewer_profiles')).toBe(1);
      await t.rows(`select public.reviewer_consent_accept('terms', $1)`, [CURRENT_CONSENTS.terms]);
      expect(await ready(t)).toBe(true);
      await t.rows(`select public.reviewer_consent_withdraw('demographics')`);
      expect(await ready(t)).toBe(false);
      expect(await t.count('public.reviewer_profiles')).toBe(0);
      // The record of what was agreed stays: four acceptances, two of them withdrawn.
      expect(await t.count('public.consents')).toBe(4);
      expect(await t.count('public.consents', 'withdrawn_at is not null')).toBe(2);
      expect(await t.errorOf(`select public.reviewer_consent_withdraw('everything')`)).toBe(INVALID);
    }));
});

describe('who reaches a profile', () => {
  it('is the person alone: another reviewer, a member of an organization and a visitor read nothing of it', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      await acceptAll(t);
      await save(t);
      await t.rows(`select public.reviewer_request_delete()`);
      await t.admin();
      const other = await reviewer(t, 'other@example.com');
      const org = await t.org('acme');
      const owner = await t.memberOf(org, 'owner@example.com', 'owner');
      for (const person of [other, owner]) {
        await t.as(person);
        expect(await t.count('public.reviewer_profiles')).toBe(0);
        expect(await t.count('public.consents')).toBe(0);
        expect(await t.count('public.reviewer_requests')).toBe(0);
      }
      await t.anon();
      expect(await t.errorOf(`select * from public.reviewer_profiles`)).toBe(DENIED);
      expect(await t.errorOf(`select public.reviewer_profile()`)).toBe(DENIED);
    }));

  it('is no anonymous session\'s: it has no account to keep a profile in', () =>
    inTx(async (t) => {
      await t.setting('public_tests', 'open');
      const visitor = await t.signUpAnonymous();
      await t.as(visitor);
      for (const call of [
        `select public.reviewer_profile()`,
        `select public.reviewer_consent_accept('terms', 'draft-1')`,
        `select public.reviewer_consent_withdraw('terms')`,
        `select public.reviewer_profile_save(1990, 'female', '35', 'bachelor', 'design')`,
        `select public.reviewer_request_delete()`,
      ]) {
        expect(await t.errorOf(call), call).toBe(DENIED);
      }
      expect(await t.value(`select (public.reviewer_whoami() ->> 'ready')::boolean`)).toBe(false);
    }));

  it('is written only through the functions: a person cannot write their own rows directly', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      expect(await t.errorOf(`insert into public.consents (user_id, kind, version) values ($1, 'terms', 'draft-1')`, [me.id])).toBe(DENIED);
      expect(await t.errorOf(`insert into public.reviewer_profiles (user_id, birth_year, gender, city, education, occupation) values ($1, 1990, 'male', '35', 'primary', 'other')`, [me.id])).toBe(DENIED);
    }));
});

describe('asking for the account to be deleted', () => {
  it('is recorded once while open, and shown back to the person', () =>
    inTx(async (t) => {
      const me = await reviewer(t);
      await t.as(me);
      expect(await t.value(`select (public.reviewer_profile() ->> 'delete_requested')::boolean`)).toBe(false);
      await t.rows(`select public.reviewer_request_delete()`);
      await t.rows(`select public.reviewer_request_delete()`);
      expect(await t.count('public.reviewer_requests')).toBe(1);
      expect(await t.value(`select (public.reviewer_profile() ->> 'delete_requested')::boolean`)).toBe(true);
    }));
});
