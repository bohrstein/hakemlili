import { describe, expect, it } from 'vitest';
import { DENIED, actAs, connect, existingAccount, inTx, waitUntilBlocked, type Person, type Tx } from '../../test/helpers';

const TABLES = ['organizations', 'org_members', 'org_invites', 'org_domains', 'audit_log'] as const;

/** Two organizations that must never see each other, and one member of each role in the first. */
async function twoOrgs(db: Tx) {
  await db.admin();
  const a = await db.org('acme');
  const b = await db.org('globex');
  const owner = await db.memberOf(a, 'owner@acme.test', 'owner');
  const admin = await db.memberOf(a, 'admin@acme.test', 'admin');
  const editor = await db.memberOf(a, 'editor@acme.test', 'editor');
  const viewer = await db.memberOf(a, 'viewer@acme.test', 'viewer');
  const outsider = await db.memberOf(b, 'owner@globex.test', 'owner');
  await db.rows(`insert into public.org_invites (org_id, email, role) values ($1, 'pending@acme.test', 'editor')`, [a]);
  await db.rows(`insert into public.org_domains (org_id, domain) values ($1, 'acme.test')`, [a]);
  await db.rows(`select private.audit($1, 'test.event', 'x')`, [a]);
  return { a, b, owner, admin, editor, viewer, outsider };
}

describe('who can read what', () => {
  it('shows a member their own organization and nothing of another', () =>
    inTx(async (db) => {
      const { a, b, outsider } = await twoOrgs(db);
      await db.as(outsider);
      expect(await db.rows(`select slug from public.organizations`)).toEqual([{ slug: 'globex' }]);
      for (const table of ['org_members', 'org_invites', 'org_domains', 'audit_log']) {
        expect(await db.count(`public.${table}`, 'org_id = $1', [a]), table).toBe(0);
      }
      expect(await db.count('public.org_members', 'org_id = $1', [b])).toBe(1);
      expect(await db.errorOf(`select * from public.console_members($1)`, [a])).toBe(DENIED);
    }));

  it('gives a visitor without a session nothing: no table, no function', () =>
    inTx(async (db) => {
      const { a } = await twoOrgs(db);
      await db.anon();
      for (const table of TABLES) {
        expect(await db.errorOf(`select * from public.${table}`), table).toBe(DENIED);
      }
      expect(await db.errorOf(`select public.console_whoami()`)).toBe(DENIED);
      expect(await db.errorOf(`select public.console_claim_memberships()`)).toBe(DENIED);
      expect(await db.errorOf(`select * from public.console_members($1)`, [a])).toBe(DENIED);
      expect(await db.errorOf(`select public.console_invite($1, 'x@acme.test', 'viewer')`, [a])).toBe(DENIED);
      expect(await db.errorOf(`select public.ops_org_create('evil', 'Evil', 'x@evil.test')`)).toBe(DENIED);
      expect(await db.errorOf(`select private.is_member($1)`, [a])).toBe(DENIED);
    }));

  it('gives a signed-in user who belongs nowhere empty results', () =>
    inTx(async (db) => {
      await twoOrgs(db);
      await db.admin();
      const nobody = await db.person('nobody@elsewhere.test');
      await db.as(nobody);
      for (const table of TABLES) {
        expect(await db.count(`public.${table}`), table).toBe(0);
      }
      expect(await db.value(`select public.console_whoami()`)).toEqual({ user_id: nobody.id, email: 'nobody@elsewhere.test', orgs: [] });
    }));

  it('lets every member see the organization and its members, but only admins and owners see invitations and the audit log', () =>
    inTx(async (db) => {
      const { a, owner, admin, editor, viewer } = await twoOrgs(db);
      for (const [person, sees] of [[owner, 1], [admin, 1], [editor, 0], [viewer, 0]] as [Person, number][]) {
        await db.as(person);
        expect(await db.count('public.organizations'), person.email).toBe(1);
        expect(await db.count('public.org_members', 'org_id = $1', [a]), person.email).toBe(4);
        expect(await db.count('public.org_domains', 'org_id = $1', [a]), person.email).toBe(1);
        expect(await db.count('public.org_invites', 'org_id = $1', [a]), person.email).toBe(sees);
        expect(await db.count('public.audit_log', 'org_id = $1', [a]), person.email).toBe(sees);
      }
    }));

  it('lists members with their e-mail to a member, highest role first', () =>
    inTx(async (db) => {
      const { a, viewer } = await twoOrgs(db);
      await db.as(viewer);
      const members = await db.rows<{ email: string; role: string }>(`select email, role from public.console_members($1)`, [a]);
      expect(members.map((m) => `${m.role}:${m.email}`)).toEqual([
        'owner:owner@acme.test',
        'admin:admin@acme.test',
        'editor:editor@acme.test',
        'viewer:viewer@acme.test',
      ]);
    }));

  it('answers whoami with the caller and only their own organizations', () =>
    inTx(async (db) => {
      const { a, b, editor } = await twoOrgs(db);
      await db.admin();
      await db.member(b, editor, 'viewer');
      await db.as(editor);
      expect(await db.value(`select public.console_whoami()`)).toEqual({
        user_id: editor.id,
        email: 'editor@acme.test',
        orgs: [
          { id: a, slug: 'acme', name: 'acme', role: 'editor' },
          { id: b, slug: 'globex', name: 'globex', role: 'viewer' },
        ],
      });
    }));
});

describe('writing', () => {
  it('refuses every direct write, even from an owner', () =>
    inTx(async (db) => {
      const { a, owner, viewer } = await twoOrgs(db);
      await db.as(owner);
      const attempts = [
        [`insert into public.organizations (slug, name) values ('mine', 'Mine')`, []],
        [`update public.organizations set name = 'renamed' where id = $1`, [a]],
        [`delete from public.organizations where id = $1`, [a]],
        [`insert into public.org_members (org_id, user_id, role) values ($1, $2, 'owner')`, [a, owner.id]],
        [`update public.org_members set role = 'owner' where org_id = $1 and user_id = $2`, [a, viewer.id]],
        [`delete from public.org_members where org_id = $1`, [a]],
        [`insert into public.org_invites (org_id, email, role) values ($1, 'x@acme.test', 'owner')`, [a]],
        [`delete from public.org_invites where org_id = $1`, [a]],
        [`insert into public.org_domains (org_id, domain) values ($1, 'gmail.com')`, [a]],
        [`insert into public.audit_log (org_id, action) values ($1, 'forged')`, [a]],
        [`select private.audit($1, 'forged')`, [a]],
        [`select private.email_may_join('x@acme.test')`, []],
      ] as [string, unknown[]][];
      for (const [sql, params] of attempts) {
        expect(await db.errorOf(sql, params), sql).toBe(DENIED);
      }
    }));

  it('keeps the audit log append-only, even for the database owner', () =>
    inTx(async (db) => {
      const { a, owner } = await twoOrgs(db);
      await db.as(owner);
      expect(await db.errorOf(`update public.audit_log set action = 'edited' where org_id = $1`, [a])).toBe(DENIED);
      expect(await db.errorOf(`delete from public.audit_log where org_id = $1`, [a])).toBe(DENIED);
      await db.admin();
      expect(await db.errorOf(`update public.audit_log set action = 'edited' where org_id = $1`, [a])).toBe(DENIED);
      expect(await db.errorOf(`delete from public.audit_log where org_id = $1`, [a])).toBe(DENIED);
      expect(await db.errorOf(`truncate public.audit_log`)).toBe(DENIED);
      expect(await db.count('public.audit_log', `org_id = $1 and action = 'test.event'`, [a])).toBe(1);
    }));

  it('keeps the audit log when its organization is deleted', () =>
    inTx(async (db) => {
      const { a } = await twoOrgs(db);
      await db.admin();
      await db.rows(`delete from public.organizations where id = $1`, [a]);
      expect(await db.count('public.org_members', 'org_id = $1', [a])).toBe(0);
      expect(await db.count('public.audit_log', 'org_id = $1', [a])).toBe(1);
    }));
});

describe('invitations', () => {
  it('lets admins and owners invite, and nobody below', () =>
    inTx(async (db) => {
      const { a, owner, admin, editor, viewer } = await twoOrgs(db);
      for (const person of [editor, viewer]) {
        await db.as(person);
        expect(await db.errorOf(`select public.console_invite($1, 'new@acme.test', 'viewer')`, [a]), person.email).toBe(DENIED);
        expect(await db.errorOf(`select public.console_invite_revoke($1, 'pending@acme.test')`, [a]), person.email).toBe(DENIED);
      }
      await db.as(admin);
      expect(await db.errorOf(`select public.console_invite($1, ' New@Acme.Test ', 'editor')`, [a])).toBeNull();
      await db.as(owner);
      expect(await db.rows(`select email, role from public.org_invites where org_id = $1 order by email`, [a])).toEqual([
        { email: 'new@acme.test', role: 'editor' },
        { email: 'pending@acme.test', role: 'editor' },
      ]);
      expect(await db.count('public.audit_log', `org_id = $1 and action = 'invite.created' and actor_id = $2`, [a, admin.id])).toBe(1);
    }));

  it('cannot be used to hand out ownership, to re-invite a member, or with a broken address', () =>
    inTx(async (db) => {
      const { a, owner } = await twoOrgs(db);
      await db.as(owner);
      expect(await db.errorOf(`select public.console_invite($1, 'x@acme.test', 'owner')`, [a])).toBe('22023');
      expect(await db.errorOf(`select public.console_invite($1, 'x@acme.test', 'superuser')`, [a])).toBe('22023');
      expect(await db.errorOf(`select public.console_invite($1, 'Editor@acme.test', 'admin')`, [a])).toBe('23505');
      expect(await db.errorOf(`select public.console_invite($1, 'not-an-address', 'viewer')`, [a])).toBe('23514');
    }));

  it('renews an invitation when sent again, and withdraws one on request', () =>
    inTx(async (db) => {
      const { a, admin } = await twoOrgs(db);
      await db.admin();
      await db.rows(`update public.org_invites set expires_at = now() - interval '1 day' where email = 'pending@acme.test'`);
      await db.as(admin);
      await db.rows(`select public.console_invite($1, 'pending@acme.test', 'viewer')`, [a]);
      expect(await db.rows(`select role, expires_at > now() as open from public.org_invites where email = 'pending@acme.test'`)).toEqual([
        { role: 'viewer', open: true },
      ]);
      expect(await db.value(`select public.console_invite_revoke($1, 'pending@acme.test')`, [a])).toBe(true);
      expect(await db.value(`select public.console_invite_revoke($1, 'pending@acme.test')`, [a])).toBe(false);
      expect(await db.count('public.org_invites', 'org_id = $1', [a])).toBe(0);
    }));

  it("leaves an owner invitation that we created out of an admin's reach", () =>
    inTx(async (db) => {
      const { a, owner, admin } = await twoOrgs(db);
      await db.admin();
      await db.rows(`insert into public.org_invites (org_id, email, role) values ($1, 'founder@acme.test', 'owner')`, [a]);
      await db.as(admin);
      expect(await db.errorOf(`select public.console_invite($1, 'founder@acme.test', 'viewer')`, [a])).toBe(DENIED);
      expect(await db.errorOf(`select public.console_invite_revoke($1, 'founder@acme.test')`, [a])).toBe(DENIED);
      await db.as(owner);
      expect(await db.value(`select public.console_invite_revoke($1, 'founder@acme.test')`, [a])).toBe(true);
    }));
});

describe('joining', () => {
  it('turns an open invitation into a membership once, with the invited role', () =>
    inTx(async (db) => {
      const { a } = await twoOrgs(db);
      await db.admin();
      const invited = await db.person('pending@acme.test');
      await db.as(invited);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(1);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);
      expect(await db.value<{ orgs: unknown[] }>(`select public.console_whoami()`)).toMatchObject({
        orgs: [{ id: a, slug: 'acme', role: 'editor' }],
      });
      await db.admin();
      expect(await db.count('public.org_invites', `email = 'pending@acme.test' and accepted_at is not null`)).toBe(1);
      expect(await db.count('public.audit_log', `action = 'member.joined' and target = $1`, [invited.id])).toBe(1);
    }));

  it('ignores an invitation that expired, one for another address, and an address that was never confirmed', () =>
    inTx(async (db) => {
      await twoOrgs(db);
      await db.admin();
      await db.rows(`delete from public.org_domains`); // only the invitation is under test here
      const other = await db.person('someone@elsewhere.test');
      const unconfirmed = await db.person('pending@acme.test', { confirmed: false });
      await db.as(other);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);
      await db.as(unconfirmed);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);

      await db.admin();
      await db.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [unconfirmed.id]);
      await db.rows(`update public.org_invites set expires_at = now() - interval '1 minute' where email = 'pending@acme.test'`);
      await db.as(unconfirmed);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);
    }));

  it('trusts the stored address, not the e-mail written in the token', () =>
    inTx(async (db) => {
      await twoOrgs(db);
      await db.admin();
      const attacker = await db.person('attacker@elsewhere.test');
      await db.as({ id: attacker.id, email: 'pending@acme.test' });
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);
      expect(await db.value<{ email: string }>(`select public.console_whoami()`)).toMatchObject({ email: 'attacker@elsewhere.test', orgs: [] });
    }));

  it('joins someone on an organization domain as a viewer, and no one else', () =>
    inTx(async (db) => {
      const { a } = await twoOrgs(db);
      await db.admin();
      const colleague = await db.person('New.Colleague@Acme.Test');
      const stranger = await db.person('stranger@acme.test.evil.example');
      await db.as(colleague);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(1);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);
      expect(await db.value<{ orgs: unknown[] }>(`select public.console_whoami()`)).toMatchObject({ orgs: [{ id: a, role: 'viewer' }] });
      await db.as(stranger);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(0);
    }));

  it('knows which addresses may get an account', () =>
    inTx(async (db) => {
      await twoOrgs(db);
      await db.admin();
      const may = (email: string) => db.value<boolean>(`select private.email_may_join($1)`, [email]);
      expect(await may('pending@acme.test')).toBe(true);
      expect(await may(' Pending@ACME.test ')).toBe(true);
      expect(await may('anyone@acme.test')).toBe(true); // the domain
      expect(await may('anyone@globex.test')).toBe(false);
      expect(await may('pending@acme.test.evil.example')).toBe(false);
      expect(await may('')).toBe(false);
      await db.rows(`update public.org_invites set expires_at = now() - interval '1 minute'`);
      await db.rows(`delete from public.org_domains`);
      expect(await may('pending@acme.test')).toBe(false);
    }));
});

describe('roles', () => {
  it('lets admins and owners change roles, and nobody below', () =>
    inTx(async (db) => {
      const { a, admin, editor, viewer } = await twoOrgs(db);
      for (const person of [editor, viewer]) {
        await db.as(person);
        expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'admin')`, [a, person.id]), person.email).toBe(DENIED);
        expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, admin.id]), person.email).toBe(DENIED);
      }
      await db.as(admin);
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'editor')`, [a, viewer.id])).toBeNull();
      expect(await db.value(`select role from public.org_members where org_id = $1 and user_id = $2`, [a, viewer.id])).toBe('editor');
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'root')`, [a, viewer.id])).toBe('22023');
      expect(await db.errorOf(`select public.console_member_set_role($1, gen_random_uuid(), 'viewer')`, [a])).toBe('P0002');
    }));

  it('lets only an owner make or unmake an owner', () =>
    inTx(async (db) => {
      const { a, owner, admin, editor } = await twoOrgs(db);
      await db.as(admin);
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'owner')`, [a, editor.id])).toBe(DENIED);
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'viewer')`, [a, owner.id])).toBe(DENIED);
      expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, owner.id])).toBe(DENIED);
      await db.as(owner);
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'owner')`, [a, admin.id])).toBeNull();
      expect(await db.count('public.org_members', `org_id = $1 and role = 'owner'`, [a])).toBe(2);
    }));

  it('always keeps one owner', () =>
    inTx(async (db) => {
      const { a, owner, admin } = await twoOrgs(db);
      await db.as(owner);
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'admin')`, [a, owner.id])).toBe('23514');
      expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, owner.id])).toBe('23514');
      await db.rows(`select public.console_member_set_role($1, $2, 'owner')`, [a, admin.id]);
      expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, owner.id])).toBeNull();
      await db.admin(); // the former owner has left and sees nothing of the organization any more
      expect(await db.rows(`select user_id from public.org_members where org_id = $1 and role = 'owner'`, [a])).toEqual([{ user_id: admin.id }]);
    }));

  it('lets a member leave, and an admin remove someone below owner', () =>
    inTx(async (db) => {
      const { a, admin, editor, viewer, outsider } = await twoOrgs(db);
      await db.as(viewer);
      expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, viewer.id])).toBeNull();
      expect(await db.count('public.organizations')).toBe(0);
      await db.as(admin);
      expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, editor.id])).toBeNull();
      expect(await db.count('public.org_members', 'org_id = $1', [a])).toBe(2);
      await db.as(outsider);
      expect(await db.errorOf(`select public.console_member_remove($1, $2)`, [a, admin.id])).toBe(DENIED);
      expect(await db.errorOf(`select public.console_member_set_role($1, $2, 'viewer')`, [a, admin.id])).toBe(DENIED);
    }));

  it('never treats an unknown role name as satisfied', () =>
    inTx(async (db) => {
      const { a, owner } = await twoOrgs(db);
      await db.as(owner);
      expect(await db.value(`select private.has_role($1, 'viewer')`, [a])).toBe(true);
      expect(await db.value(`select private.has_role($1, 'owner')`, [a])).toBe(true);
      expect(await db.value(`select private.has_role($1, 'nonsense')`, [a])).toBe(false);
      expect(await db.value(`select private.has_role($1, null)`, [a])).toBe(false);
    }));
});

describe('what we do (ops)', () => {
  it('is closed to every signed-in user', () =>
    inTx(async (db) => {
      const { a, owner } = await twoOrgs(db);
      await db.as(owner);
      expect(await db.errorOf(`select public.ops_org_create('mine', 'Mine', 'me@mine.test')`)).toBe(DENIED);
      expect(await db.errorOf(`select public.ops_org_add_domain($1, 'gmail.com')`, [a])).toBe(DENIED);
    }));

  it('creates an organization whose first owner joins by signing in', () =>
    inTx(async (db) => {
      await db.service();
      const org = await db.value<string>(`select public.ops_org_create('initech', ' Initech ', ' Founder@Initech.Test ')`);
      await db.rows(`select public.ops_org_add_domain($1, 'Initech.Test')`, [org]);
      await db.admin();
      const founder = await db.person('founder@initech.test');
      const colleague = await db.person('colleague@initech.test');
      await db.as(founder);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(1);
      expect(await db.value<{ orgs: unknown[] }>(`select public.console_whoami()`)).toMatchObject({
        orgs: [{ id: org, slug: 'initech', name: 'Initech', role: 'owner' }],
      });
      await db.as(colleague);
      expect(await db.value(`select public.console_claim_memberships()`)).toBe(1);
      expect(await db.value<{ orgs: unknown[] }>(`select public.console_whoami()`)).toMatchObject({ orgs: [{ id: org, role: 'viewer' }] });
    }));

  it('refuses a slug or a domain that is not well formed', () =>
    inTx(async (db) => {
      await db.service();
      for (const slug of ['Has Space', '-leading', 'trailing-', 'UPPER', '', 'a'.repeat(41)]) {
        expect(await db.errorOf(`select public.ops_org_create($1, 'Name', 'x@x.test')`, [slug]), slug).toBe('23514');
      }
      const org = await db.value<string>(`select public.ops_org_create('ok-slug-1', 'Name', 'x@x.test')`);
      expect(await db.errorOf(`select public.ops_org_add_domain($1, 'no-dot')`, [org])).toBe('23514');
      expect(await db.errorOf(`select public.ops_org_add_domain($1, 'spa ce.test')`, [org])).toBe('23514');
    }));
});

describe('two changes at once', () => {
  // The one test that commits: two sessions have to see each other's work. It cleans up after itself, except for
  // its audit rows, which are append-only by design (the scratch database is recreated on every run).
  it('cannot leave an organization without an owner', async () => {
    const admin = await connect();
    const first = await connect();
    const second = await connect();
    const tag = Math.random().toString(36).slice(2, 10);
    let org: string | undefined;
    const people: Person[] = [];
    try {
      org = (await admin.query(`insert into public.organizations (slug, name) values ($1, $1) returning id`, [`race-${tag}`])).rows[0].id as string;
      for (const name of ['one', 'two']) {
        const email = `${name}-${tag}@race.test`;
        const person = await existingAccount(admin, email);
        await admin.query(`insert into public.org_members (org_id, user_id, role) values ($1, $2, 'owner')`, [org, person.id]);
        people.push(person);
      }
      const [one, two] = people as [Person, Person];

      // Each owner removes the other. The first has not committed when the second starts.
      await first.query('begin');
      await actAs(first, one);
      await first.query(`select public.console_member_remove($1, $2)`, [org, two.id]);

      await second.query('begin');
      await actAs(second, two);
      const pid = (await second.query(`select pg_backend_pid() as pid`)).rows[0].pid as number;
      const outcome = second.query(`select public.console_member_remove($1, $2)`, [org, one.id]).then(
        () => null,
        (error: { code?: string }) => error.code ?? 'unknown',
      );
      const blocked = await waitUntilBlocked(admin, pid);
      await first.query('commit');
      const code = await outcome;
      await second.query(code === null ? 'commit' : 'rollback');

      expect(blocked, 'the second removal should wait for the first').toBe(true);
      expect(code).toBe(DENIED);
      const owners = await admin.query(`select user_id from public.org_members where org_id = $1 and role = 'owner'`, [org]);
      expect(owners.rows).toEqual([{ user_id: one.id }]);
    } finally {
      await first.query('rollback').catch(() => undefined);
      await second.query('rollback').catch(() => undefined);
      if (org) await admin.query(`delete from public.organizations where id = $1`, [org]);
      for (const person of people) await admin.query(`delete from auth.users where id = $1`, [person.id]);
      await Promise.all([admin.end(), first.end(), second.end()]);
    }
  });
});
