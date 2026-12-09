import { describe, expect, it } from 'vitest';
import { claimMemberships, inviteMember, listInvites, listMembers, markTutorialSeen, myTutorialSeen, removeMember, revokeInvite, setMemberRole, whoami } from '../console';
import { DbError, type RpcClient } from '../rpc';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

/** A client that records the call and answers with `data` or with an error of SQLSTATE `code`. */
function client(answer: { data?: unknown; code?: string; throws?: boolean }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    if (answer.throws) throw new Error('network down: secret-bearing text');
    return answer.code ? { data: null, error: { code: answer.code, message: 'not allowed for user 123' } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(DbError);
    return (error as DbError).code;
  }
  throw new Error('expected a DbError');
};

describe('whoami', () => {
  it('returns the caller and their organizations', async () => {
    const c = client({ data: { user_id: USER, email: 'me@example.com', orgs: [{ id: ORG, slug: 'acme', name: 'Acme', role: 'admin' }] } });
    expect(await whoami(c)).toEqual({ userId: USER, email: 'me@example.com', orgs: [{ id: ORG, slug: 'acme', name: 'Acme', role: 'admin' }] });
    expect(c.calls).toEqual([{ fn: 'console_whoami', args: undefined }]);
  });

  it('is null when nobody is signed in', async () => {
    expect(await whoami(client({ data: { user_id: null, email: null, orgs: [] } }))).toBeNull();
  });

  it('refuses an answer of the wrong shape instead of passing it on', async () => {
    expect(await codeOf(whoami(client({ data: { user_id: USER, email: 'me@example.com', orgs: [{ id: ORG, slug: 'acme', name: 'Acme', role: 'superuser' }] } })))).toBe('unexpected');
    expect(await codeOf(whoami(client({ data: 'nope' })))).toBe('unexpected');
  });
});

describe('reads', () => {
  it('counts the memberships a sign-in claimed', async () => {
    const c = client({ data: 2 });
    expect(await claimMemberships(c)).toBe(2);
    expect(c.calls[0]?.fn).toBe('console_claim_memberships');
  });

  it('lists members in the names the interface uses', async () => {
    const c = client({ data: [{ user_id: USER, email: 'me@example.com', role: 'owner', joined_at: '2026-11-15T09:00:00+00:00' }] });
    expect(await listMembers(c, ORG)).toEqual([{ userId: USER, email: 'me@example.com', role: 'owner', joinedAt: '2026-11-15T09:00:00+00:00' }]);
    expect(c.calls).toEqual([{ fn: 'console_members', args: { p_org: ORG } }]);
  });

  it('lists open invitations', async () => {
    const c = client({ data: [{ email: 'new@example.com', role: 'editor', invited_at: '2026-11-14T09:00:00+00:00', expires_at: '2026-11-28T09:00:00+00:00' }] });
    expect(await listInvites(c, ORG)).toEqual([{ email: 'new@example.com', role: 'editor', invitedAt: '2026-11-14T09:00:00+00:00', expiresAt: '2026-11-28T09:00:00+00:00' }]);
    expect(c.calls).toEqual([{ fn: 'console_invites', args: { p_org: ORG } }]);
  });
});

describe('writes', () => {
  it('pass the organization, the person and the role to the right function', async () => {
    const c = client({ data: null });
    await inviteMember(c, ORG, 'new@example.com', 'viewer');
    await setMemberRole(c, ORG, USER, 'admin');
    await removeMember(c, ORG, USER);
    expect(c.calls).toEqual([
      { fn: 'console_invite', args: { p_org: ORG, p_email: 'new@example.com', p_role: 'viewer' } },
      { fn: 'console_member_set_role', args: { p_org: ORG, p_user: USER, p_role: 'admin' } },
      { fn: 'console_member_remove', args: { p_org: ORG, p_user: USER } },
    ]);
  });

  it('says whether an invitation was there to withdraw', async () => {
    expect(await revokeInvite(client({ data: true }), ORG, 'new@example.com')).toBe(true);
    expect(await revokeInvite(client({ data: false }), ORG, 'new@example.com')).toBe(false);
  });
});

describe('tutorial', () => {
  it('reports whether the tutorial was seen', async () => {
    expect(await myTutorialSeen(client({ data: true }))).toBe(true);
    expect(await myTutorialSeen(client({ data: false }))).toBe(false);
    const c = client({ data: false });
    expect(c.calls[0]).toBeUndefined();
    await myTutorialSeen(c);
    expect(c.calls[0]?.fn).toBe('console_my_tutorial_seen');
    expect(c.calls[0]?.args).toBeUndefined();
  });

  it('marks the tutorial as seen', async () => {
    const c = client({ data: null });
    await markTutorialSeen(c);
    expect(c.calls[0]?.fn).toBe('console_tutorial_mark_seen');
    expect(c.calls[0]?.args).toBeUndefined();
  });

  it('bubbles a database error from mark_seen', async () => {
    expect(await codeOf(markTutorialSeen(client({ code: '42501' })))).toBe('forbidden');
  });
});

describe('refusals', () => {
  it.each([
    ['42501', 'forbidden'],
    ['22023', 'invalid'],
    ['23505', 'conflict'],
    ['P0002', 'not_found'],
    ['PGRST301', 'signed_out'],
    ['57014', 'unavailable'],
  ])('reads SQLSTATE %s as %s', async (state, code) => {
    expect(await codeOf(listMembers(client({ code: state }), ORG))).toBe(code);
  });

  it('reads a check violation as a broken address when inviting, and as the last owner when changing or removing', async () => {
    expect(await codeOf(inviteMember(client({ code: '23514' }), ORG, 'broken', 'viewer'))).toBe('invalid');
    expect(await codeOf(setMemberRole(client({ code: '23514' }), ORG, USER, 'viewer'))).toBe('last_owner');
    expect(await codeOf(removeMember(client({ code: '23514' }), ORG, USER))).toBe('last_owner');
  });

  it('reports a database that cannot be reached, without the text of the failure', async () => {
    const work = listMembers(client({ throws: true }), ORG);
    await expect(work).rejects.toMatchObject({ code: 'unavailable' });
    await expect(work).rejects.not.toThrow(/secret-bearing/);
  });

  it('never carries the database\'s own message', async () => {
    try {
      await listMembers(client({ code: '42501' }), ORG);
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('user 123');
      expect(JSON.stringify(error)).not.toContain('user 123');
    }
  });
});
