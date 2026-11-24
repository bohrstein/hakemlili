import { describe, expect, it } from 'vitest';
import { DENIED, inTx } from '../../test/helpers';

const INVALID = '22023';

/**
 * Reviewer accounts (0020, D-046). The gate of 0002 keeps its door for addresses an organization expects, and learns
 * two more, each behind a switch that is closed unless set: the reviewer door and the anonymous session of a public
 * test.
 */
describe('the reviewer door', () => {
  it('is closed unless the switch is set: an address with no invitation is refused, door or not', () =>
    inTx(async (t) => {
      expect(await t.errorOf(`insert into auth.users (email, raw_user_meta_data) values ('new@example.com', '{"door": "reviewer"}')`)).toBe(DENIED);
      await t.setting('reviewer_signup', 'closed');
      expect(await t.errorOf(`insert into auth.users (email, raw_user_meta_data) values ('new@example.com', '{"door": "reviewer"}')`)).toBe(DENIED);
    }));

  it('opens an account for any address at the reviewer door while the switch is open', () =>
    inTx(async (t) => {
      await t.setting('reviewer_signup', 'open');
      const person = await t.signUpReviewer('new@example.com');
      expect(person.id).toMatch(/^[0-9a-f-]{36}$/);
    }));

  it('still refuses an address that does not ask for the door, and an account without an address', () =>
    inTx(async (t) => {
      await t.setting('reviewer_signup', 'open');
      expect(await t.errorOf(`insert into auth.users (email) values ('console@example.com')`)).toBe(DENIED);
      expect(await t.errorOf(`insert into auth.users (email, raw_user_meta_data) values ('other@example.com', '{"door": "console"}')`)).toBe(DENIED);
      expect(await t.errorOf(`insert into auth.users (email, raw_user_meta_data) values (null, '{"door": "reviewer"}')`)).toBe(DENIED);
    }));

  it('leaves the console\'s door as it was: an invited address gets in with every switch closed', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      await t.rows(`insert into public.org_invites (org_id, email, role) values ($1, 'invited@example.com', 'viewer')`, [org]);
      await t.signUp('invited@example.com');
    }));

  it('gives no organization: a reviewer who signs up is a member of nothing until invited', () =>
    inTx(async (t) => {
      await t.org('acme');
      await t.setting('reviewer_signup', 'open');
      const person = await t.signUpReviewer('new@example.com');
      await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id]);
      await t.as(person);
      expect(await t.value(`select public.console_claim_memberships()`)).toBe(0);
      await t.admin();
      expect(await t.count('public.org_members', 'user_id = $1', [person.id])).toBe(0);
    }));
});

describe('an anonymous session', () => {
  it('is refused while public tests are closed', () =>
    inTx(async (t) => {
      expect(await t.errorOf(`insert into auth.users (email, is_anonymous) values (null, true)`)).toBe(DENIED);
      await t.setting('reviewer_signup', 'open');
      expect(await t.errorOf(`insert into auth.users (email, is_anonymous) values (null, true)`)).toBe(DENIED);
    }));

  it('is opened while public tests are open', () =>
    inTx(async (t) => {
      await t.setting('public_tests', 'open');
      const visitor = await t.signUpAnonymous();
      expect(await t.value(`select is_anonymous from auth.users where id = $1`, [visitor.id])).toBe(true);
    }));

  it('becomes an account with an address only while reviewer sign-up is open', () =>
    inTx(async (t) => {
      await t.setting('public_tests', 'open');
      const visitor = await t.signUpAnonymous();
      const upgrade = `update auth.users set email = 'kept@example.com', is_anonymous = false where id = $1`;
      expect(await t.errorOf(upgrade, [visitor.id])).toBe(DENIED);
      await t.setting('reviewer_signup', 'open');
      expect(await t.errorOf(upgrade, [visitor.id])).toBeNull();
      expect(await t.value(`select email from auth.users where id = $1`, [visitor.id])).toBe('kept@example.com');
    }));

  it('cannot take an address and stay nameless: the step out of anonymity needs an address', () =>
    inTx(async (t) => {
      await t.setting('public_tests', 'open');
      await t.setting('reviewer_signup', 'open');
      const visitor = await t.signUpAnonymous();
      expect(await t.errorOf(`update auth.users set is_anonymous = false where id = $1`, [visitor.id])).toBe(DENIED);
    }));

  it('leaves other changes to an account alone', () =>
    inTx(async (t) => {
      const person = await t.person('old@example.com');
      expect(await t.errorOf(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id])).toBeNull();
      await t.setting('public_tests', 'open');
      const visitor = await t.signUpAnonymous();
      expect(await t.errorOf(`update auth.users set raw_user_meta_data = '{"x": 1}' where id = $1`, [visitor.id])).toBeNull();
    }));
});

describe('ops_setting_set', () => {
  it('is ours: the service role sets a switch, nobody else may', () =>
    inTx(async (t) => {
      const person = await t.person('me@example.com');
      await t.as(person);
      expect(await t.errorOf(`select public.ops_setting_set('reviewer_signup', 'open')`)).toBe(DENIED);
      await t.anon();
      expect(await t.errorOf(`select public.ops_setting_set('reviewer_signup', 'open')`)).toBe(DENIED);
      await t.service();
      expect(await t.errorOf(`select public.ops_setting_set('reviewer_signup', 'open')`)).toBeNull();
      await t.admin();
      expect(await t.value(`select value from private.settings where key = 'reviewer_signup'`)).toBe('open');
    }));

  it('knows two switches and two values, and sets one again in place', () =>
    inTx(async (t) => {
      expect(await t.errorOf(`select public.ops_setting_set('open_everything', 'open')`)).toBe(INVALID);
      expect(await t.errorOf(`select public.ops_setting_set('public_tests', 'maybe')`)).toBe(INVALID);
      expect(await t.errorOf(`select public.ops_setting_set(null, 'open')`)).toBe(INVALID);
      await t.setting('public_tests', 'open');
      await t.setting('public_tests', 'closed');
      expect(await t.count('private.settings', `key = 'public_tests'`)).toBe(1);
      expect(await t.value(`select private.setting_open('public_tests')`)).toBe(false);
    }));

  it('keeps the switches out of every client\'s reach', () =>
    inTx(async (t) => {
      const person = await t.person('me@example.com');
      await t.as(person);
      expect(await t.errorOf(`select * from private.settings`)).toBe(DENIED);
      expect(await t.errorOf(`select private.setting_open('public_tests')`)).toBe(DENIED);
      await t.anon();
      expect(await t.errorOf(`select * from private.settings`)).toBe(DENIED);
    }));
});

describe('reviewer_whoami', () => {
  // `ready` joined in 0021 (a profile and the current texts); none of these has them.
  it('tells a reviewer, a member and an anonymous session apart', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      const member = await t.memberOf(org, 'member@example.com', 'viewer');
      await t.setting('reviewer_signup', 'open');
      await t.setting('public_tests', 'open');
      const reviewer = await t.signUpReviewer('Reviewer@Example.com');
      await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [reviewer.id]);
      const visitor = await t.signUpAnonymous();

      await t.as(reviewer);
      expect(await t.value(`select public.reviewer_whoami()`)).toEqual({ user_id: reviewer.id, email: 'reviewer@example.com', anonymous: false, member: false, ready: false });
      await t.as(member);
      expect(await t.value(`select public.reviewer_whoami()`)).toEqual({ user_id: member.id, email: 'member@example.com', anonymous: false, member: true, ready: false });
      await t.as(visitor);
      expect(await t.value(`select public.reviewer_whoami()`)).toEqual({ user_id: visitor.id, email: null, anonymous: true, member: false, ready: false });
    }));

  it('gives no address before it is confirmed, and refuses a visitor without a session', () =>
    inTx(async (t) => {
      await t.setting('reviewer_signup', 'open');
      const reviewer = await t.signUpReviewer('new@example.com');
      await t.as(reviewer);
      expect(await t.value(`select public.reviewer_whoami() ->> 'email'`)).toBeNull();
      await t.anon();
      expect(await t.errorOf(`select public.reviewer_whoami()`)).toBe(DENIED);
    }));
});
