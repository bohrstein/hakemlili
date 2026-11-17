import { describe, expect, it } from 'vitest';
import { DENIED, inTx } from '../../test/helpers';

/**
 * Who may get an account (0002). `signUp` does what Supabase Auth does on a first sign-in: it inserts the row. The
 * fixture helper `person` steps around the gate on purpose; these tests do not use it for the person under test.
 */
describe('sign-up gate', () => {
  it('refuses an account for an address nobody expects', () =>
    inTx(async (t) => {
      await t.org('acme');
      expect(await t.errorOf(`insert into auth.users (email) values ('stranger@example.com')`)).toBe(DENIED);
      expect(await t.count('auth.users', `email = 'stranger@example.com'`)).toBe(0);
    }));

  it('opens an account for an address with an open invitation', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      await t.rows(`insert into public.org_invites (org_id, email, role) values ($1, 'new@example.com', 'editor')`, [org]);
      const person = await t.signUp('new@example.com');
      expect(person.id).toMatch(/^[0-9a-f-]{36}$/);
    }));

  it('opens an account for an address on an organization domain', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      await t.rows(`insert into public.org_domains (org_id, domain) values ($1, 'example.org')`, [org]);
      await t.signUp('anyone@example.org');
      expect(await t.errorOf(`insert into auth.users (email) values ('anyone@example.net')`)).toBe(DENIED);
    }));

  it('treats the address as Auth sends it: case and surrounding space do not matter', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      await t.rows(`insert into public.org_invites (org_id, email, role) values ($1, 'new@example.com', 'viewer')`, [org]);
      await t.signUp(' New@Example.COM ');
    }));

  it('does not count an invitation that has expired or was already used', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      await t.rows(
        `insert into public.org_invites (org_id, email, role, expires_at) values ($1, 'late@example.com', 'viewer', now() - interval '1 minute')`,
        [org],
      );
      await t.rows(
        `insert into public.org_invites (org_id, email, role, accepted_at) values ($1, 'used@example.com', 'viewer', now())`,
        [org],
      );
      expect(await t.errorOf(`insert into auth.users (email) values ('late@example.com')`)).toBe(DENIED);
      expect(await t.errorOf(`insert into auth.users (email) values ('used@example.com')`)).toBe(DENIED);
    }));

  it('refuses an account without an address, so no anonymous session can exist', () =>
    inTx(async (t) => {
      expect(await t.errorOf(`insert into auth.users (email) values (null)`)).toBe(DENIED);
    }));

  it('leaves an existing account alone: the gate is for new rows only', () =>
    inTx(async (t) => {
      const person = await t.person('old@example.com');
      expect(await t.errorOf(`update auth.users set email_confirmed_at = now(), email = 'renamed@example.com' where id = $1`, [person.id])).toBeNull();
    }));

  it('cannot be called by a client, signed in or not', () =>
    inTx(async (t) => {
      const person = await t.person('me@example.com');
      await t.anon();
      expect(await t.errorOf(`select private.signup_gate()`)).toBe(DENIED);
      expect(await t.errorOf(`select private.email_may_join('me@example.com')`)).toBe(DENIED);
      await t.as(person);
      expect(await t.errorOf(`select private.signup_gate()`)).toBe(DENIED);
      expect(await t.errorOf(`select private.email_may_join('me@example.com')`)).toBe(DENIED);
    }));
});

describe('open invitations', () => {
  it('lists what nobody has used yet to admins and owners, newest first, expired ones included', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      const admin = await t.memberOf(org, 'admin@example.com', 'admin');
      await t.rows(`insert into public.org_invites (org_id, email, role, created_at) values ($1, 'first@example.com', 'viewer', now() - interval '2 days')`, [org]);
      await t.rows(`insert into public.org_invites (org_id, email, role, created_at, expires_at) values ($1, 'late@example.com', 'editor', now() - interval '20 days', now() - interval '6 days')`, [org]);
      await t.rows(`insert into public.org_invites (org_id, email, role, accepted_at) values ($1, 'used@example.com', 'viewer', now())`, [org]);
      await t.as(admin);
      const rows = await t.rows<{ email: string; role: string; expires_at: Date }>(`select * from public.console_invites($1)`, [org]);
      expect(rows.map((row) => row.email)).toEqual(['first@example.com', 'late@example.com']);
      expect(rows[0]?.role).toBe('viewer');
      expect(rows[1]?.expires_at.getTime()).toBeLessThan(Date.now());
    }));

  it('is refused to editors and viewers, to members of another organization and to a visitor', () =>
    inTx(async (t) => {
      const org = await t.org('acme');
      const other = await t.org('globex');
      const editor = await t.memberOf(org, 'editor@example.com', 'editor');
      const viewer = await t.memberOf(org, 'viewer@example.com', 'viewer');
      const outsider = await t.memberOf(other, 'owner@example.net', 'owner');
      for (const person of [editor, viewer, outsider]) {
        await t.as(person);
        expect(await t.errorOf(`select * from public.console_invites($1)`, [org])).toBe(DENIED);
      }
      await t.anon();
      expect(await t.errorOf(`select * from public.console_invites($1)`, [org])).toBe(DENIED);
    }));
});

