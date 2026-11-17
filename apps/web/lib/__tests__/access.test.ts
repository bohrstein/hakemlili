import { describe, expect, it } from 'vitest';
import type { Membership, Whoami } from '@hakemli/db';
import { initials, orgAccess, preferredOrg } from '../access';

const org = (slug: string, role: Membership['role']): Membership => ({ id: `00000000-0000-4000-8000-${slug.padEnd(12, '0').slice(0, 12)}`, slug, name: slug, role });
const me = (...orgs: Membership[]): Whoami => ({ userId: '22222222-2222-4222-8222-222222222222', email: 'me@example.com', orgs });

describe('orgAccess', () => {
  it('sends a visitor without a session to sign in', () => {
    expect(orgAccess(null, 'acme')).toEqual({ kind: 'signin' });
  });

  it('opens an organization to its member', () => {
    const who = me(org('acme', 'viewer'));
    expect(orgAccess(who, 'acme')).toEqual({ kind: 'ok', me: who, org: who.orgs[0] });
  });

  it('answers "no such page" for an organization the person is not in, whether it exists or not', () => {
    const who = me(org('acme', 'owner'));
    expect(orgAccess(who, 'globex')).toEqual({ kind: 'missing' });
    expect(orgAccess(who, 'no-such-org')).toEqual({ kind: 'missing' });
    expect(orgAccess(me(), 'acme')).toEqual({ kind: 'missing' });
  });

  it.each([
    ['viewer', 'admin', 'missing'],
    ['editor', 'admin', 'missing'],
    ['admin', 'admin', 'ok'],
    ['owner', 'admin', 'ok'],
    ['admin', 'owner', 'missing'],
    ['viewer', 'viewer', 'ok'],
  ] as const)('a %s opening a page for %s-and-up gets "%s"', (role, min, kind) => {
    expect(orgAccess(me(org('acme', role)), 'acme', min).kind).toBe(kind);
  });

  it('judges the role in the organization asked for, not in another one', () => {
    const who = me(org('acme', 'viewer'), org('globex', 'owner'));
    expect(orgAccess(who, 'acme', 'admin').kind).toBe('missing');
    expect(orgAccess(who, 'globex', 'admin').kind).toBe('ok');
  });
});

describe('preferredOrg', () => {
  const orgs = [org('acme', 'viewer'), org('globex', 'owner')];

  it('opens the organization last worked in', () => {
    expect(preferredOrg(orgs, 'globex')?.slug).toBe('globex');
  });

  it('falls back to the first when the remembered one is gone or was never set', () => {
    expect(preferredOrg(orgs, 'left-it')?.slug).toBe('acme');
    expect(preferredOrg(orgs, null)?.slug).toBe('acme');
    expect(preferredOrg(orgs, undefined)?.slug).toBe('acme');
  });

  it('has nothing to open for a person who belongs nowhere', () => {
    expect(preferredOrg([], 'acme')).toBeNull();
  });
});

describe('initials', () => {
  it.each([
    ['ayse.yilmaz@example.com', 'AY'],
    ['ayse@example.com', 'AY'],
    ['a@example.com', 'A'],
    ['first-last+tag@example.com', 'FL'],
    ['', '?'],
    [null, '?'],
  ])('stands %s as %s', (email, expected) => {
    expect(initials(email)).toBe(expected);
  });
});
