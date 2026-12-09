import { describe, expect, it } from 'vitest';
import { DENIED, inTx, type Tx } from '../../test/helpers';

async function member(t: Tx, email: string) {
  await t.admin();
  const org = await t.org('acme');
  return t.memberOf(org, email, 'editor');
}

describe('console_my_tutorial_seen', () => {
  it('is false before mark_seen and true after', () =>
    inTx(async (t) => {
      const person = await member(t, 'me@example.com');
      await t.as(person);
      expect(await t.value(`select public.console_my_tutorial_seen()`)).toBe(false);
      await t.rows(`select public.console_tutorial_mark_seen()`);
      expect(await t.value(`select public.console_my_tutorial_seen()`)).toBe(true);
    }));

  it('is not affected by another person marking seen', () =>
    inTx(async (t) => {
      const me = await member(t, 'me@example.com');
      const other = await member(t, 'other@example.com');
      await t.as(other);
      await t.rows(`select public.console_tutorial_mark_seen()`);
      await t.as(me);
      expect(await t.value(`select public.console_my_tutorial_seen()`)).toBe(false);
      expect(await t.count('public.console_tutorials')).toBe(0);
    }));
});

describe('console_tutorial_mark_seen', () => {
  it('is idempotent: a second call does not add a row', () =>
    inTx(async (t) => {
      const person = await member(t, 'me@example.com');
      await t.as(person);
      await t.rows(`select public.console_tutorial_mark_seen()`);
      await t.rows(`select public.console_tutorial_mark_seen()`);
      await t.admin();
      expect(await t.count('public.console_tutorials')).toBe(1);
    }));

  it('is not callable by a visitor', () =>
    inTx(async (t) => {
      await t.anon();
      expect(await t.errorOf(`select public.console_tutorial_mark_seen()`)).toBe(DENIED);
      expect(await t.errorOf(`select public.console_my_tutorial_seen()`)).toBe(DENIED);
    }));

  it('cannot be written directly by the person', () =>
    inTx(async (t) => {
      const person = await member(t, 'me@example.com');
      await t.as(person);
      expect(await t.errorOf(`insert into public.console_tutorials (user_id, tutorial_seen_at) values ($1, now())`, [person.id])).toBe(DENIED);
    }));
});
