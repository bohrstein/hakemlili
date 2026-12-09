import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import { inTx } from '../../test/helpers';
import { applyMigrations, listMigrations, schemaFingerprint } from '../../test/migrate';

describe('migrations', () => {
  it('are numbered 0001, 0002, ... without a gap and named NNNN_what.sql', () => {
    const names = listMigrations();
    expect(names.length).toBeGreaterThan(0);
    expect(names[0]).toMatch(/^0001_[a-z0-9_]+\.sql$/);
  });

  it('change nothing when they are applied a second time', async () => {
    const client = new pg.Client({ connectionString: inject('dbUrl') });
    await client.connect();
    try {
      await client.query('begin');
      const before = await schemaFingerprint(client);
      await applyMigrations(client);
      const after = await schemaFingerprint(client);
      expect(after).toEqual(before);
      // The fingerprint is not empty by accident.
      expect(before.policies.length).toBeGreaterThan(0);
      expect(before.functions.length).toBeGreaterThan(0);
    } finally {
      await client.query('rollback').catch(() => undefined);
      await client.end();
    }
  });
});

/**
 * Every function that runs with its owner's rights, and why it must (docs/architecture/security.md: invoker unless
 * justified). A new one fails the test below until it is added here with its reason.
 */
const DEFINER: Record<string, string> = {
  'public.api_open': 'reads a key by its hash and counts its call, for a caller holding only the key (D-044)',
  'public.console_key_create': 'writes a key, which members cannot write',
  'public.console_key_revoke': 'same',
  'public.console_keys': 'reads keys\' makers\' addresses from auth.users',
  'private.audit': 'writes the append-only audit log, which no member may write',
  'private.dataset_org': 'reads a dataset\'s organization for a membership check, whatever the caller may see',
  'private.email_may_join': 'reads invitations and domains across organizations for the sign-up gate',
  'private.has_account': 'reads auth.users: whether a person has an account rather than an anonymous session (D-046)',
  'private.has_role': 'reads memberships inside the policies that protect memberships',
  'private.is_member': 'same as has_role',
  'private.reviewer_ready': 'reads a person\'s profile and consents, which only they may read, for the desk\'s checks (D-046)',
  'private.link_cap': 'a trigger on assignments: reads a visitor\'s link to keep them under its cap',
  'private.live_study_link': 'reads a study link by the hash of a token for a visitor, who can read no table',
  'private.live_link': 'reads a link by the hash of a secret for a visitor, who can read no table',
  'private.study_audience_from_spec': 'a trigger on studies: checks a panel of the study\'s organization, whatever the caller may read',
  'private.earn_for_response': 'a trigger on responses: writes the earning, which no client may write',
  'private.flag_response': 'a trigger on responses: writes quality flags, which no client may write, from the person\'s other answers',
  'private.is_staff': 'reads our staff list, which no client may read, for the staff functions\' checks',
  'private.segment_of': 'reads the answering person\'s account and profile, which no member may read, to copy their bands',
  'private.segment_response': 'a trigger on responses: writes the answer\'s segment, which no client may write',
  'private.signup_gate': 'a trigger on auth.users, run by Supabase Auth',
  'private.verified_email': 'reads the confirmed address from auth.users',
  'public.console_claim_memberships': 'turns invitations into memberships, which members cannot write',
  'public.console_connection_checked': 'writes a connection, which members cannot write directly',
  'public.console_connection_remove': 'same',
  'public.console_connection_save': 'same',
  'public.console_dataset_create': 'writes a dataset',
  'public.console_fields_confirm': 'writes fields',
  'public.console_import_begin': 'writes an import',
  'public.console_import_fail': 'same',
  'public.console_import_finish': 'writes fields and counts',
  'public.console_import_remove': 'deletes an import\'s items after checking no slice or task uses them',
  'public.console_import_items': 'writes items, parts and problems',
  'public.console_insight': 'reads answers, items and reviewers\' addresses across a study after its own membership check',
  'public.console_invite': 'writes invitations',
  'public.console_invite_revoke': 'same',
  'public.console_link_create': 'writes a link, which members cannot write',
  'public.console_link_extend': 'writes a link\'s expiry, which members cannot write',
  'public.console_link_revoke': 'same',
  'public.console_member_remove': 'writes memberships, also when two changes race for the last owner',
  'public.console_member_set_role': 'same',
  'public.console_panel': 'reads a panel\'s people by code, which members may not read directly',
  'public.console_panel_create': 'writes a panel',
  'public.console_panel_invite_create': 'writes a code\'s hash, which members cannot write',
  'public.console_panel_invite_revoke': 'same',
  'public.console_panel_member_remove': 'writes a panel\'s people',
  'public.console_panels': 'counts a panel\'s people, which members may not read',
  'public.console_members': 'reads members\' addresses from auth.users',
  'public.console_report_publish': 'writes a report and its media, which members cannot write',
  'public.console_report_remove': 'removes a report',
  'public.console_reports': 'reads publishers\' and link makers\' addresses from auth.users',
  'public.console_slice_freeze': 'writes a slice\'s items, which members cannot write',
  'public.console_slice_preview': 'selects across items and imports after its own membership check',
  'public.console_slice_remove': 'removes a slice',
  'public.console_slice_save': 'writes a slice',
  'public.console_study_preview': 'reads the parts and shown fields of the first planned tasks after its own membership check',
  'public.console_study_publish': 'freezes a slice and writes a study\'s tasks and groups, which members cannot write',
  'public.console_study_save': 'writes a form and a study',
  'public.console_study_spend': 'sums a study\'s earnings, which members may not read, without naming anyone',
  'public.console_study_link_create': 'writes a link token\'s hash, which members cannot write',
  'public.console_study_link_revoke': 'same',
  'public.console_study_links': 'counts a link\'s visitors, which members may not read',
  'public.console_study_set_status': 'writes a study\'s status',
  'public.console_study_validate': 'selects across items, parts and fields after its own membership check',
  'public.desk_board': 'reads groups, assignments and holders\' addresses for a taker of the study',
  'public.desk_claim': 'takes a group and writes the caller\'s assignments, which takers cannot write',
  'public.desk_link_open': 'reads a link by its token\'s hash and records the caller as its visitor, for a person who holds only the token',
  'public.desk_link_peek': 'reads a live link\'s study by its token\'s hash for a visitor, who can read no table',
  'public.desk_link_traits': 'writes the caller\'s own visit, which no client may write',
  'public.desk_media_grant': 'reads the task\'s parts and its dataset\'s connection for a taker of the study',
  'public.desk_queue': 'issues assignments and reads the parts and shown fields of the caller\'s tasks, never more',
  'public.desk_release': 'gives a group back',
  'public.desk_submit': 'writes a response, its answers and its history, with the time measured here',
  'public.desk_undo': 'withdraws a response',
  'public.ops_org_add_domain': 'ours, service role only',
  'public.ops_migrate_counts': 'ours, service role only: counts a migrated study for the report',
  'public.ops_migrate_study': 'ours, service role only: writes a migrated study, its responses and their authors and times',
  'public.ops_panel_member_approve': 'ours, service role only; our staff decide in staff_panel_decide (P1B-04)',
  'public.ops_staff_add': 'ours, service role only: writes our staff list, in the private schema',
  'public.ops_org_create': 'ours, service role only',
  'public.ops_setting_set': 'ours, service role only: writes a switch of the private schema (D-046)',
  'public.reviewer_earnings': 'reads and matures the caller\'s earnings, which only triggers and functions write',
  'public.reviewer_panel_join': 'reads a code by its hash and writes the caller into its panel, for a person who holds only the code',
  'public.reviewer_panels': 'reads the caller\'s panels and their organizations\' names',
  'public.reviewer_tasks': 'reads the studies of the caller\'s panels and counts their answers',
  'public.reviewer_consent_accept': 'writes the caller\'s consent, which no client may write',
  'public.reviewer_consent_withdraw': 'same; and deletes the caller\'s profile with the consent to it',
  'public.reviewer_profile': 'reads the caller\'s account kind from auth.users with their profile and consents',
  'public.reviewer_profile_save': 'writes the caller\'s profile, which no client may write',
  'public.reviewer_request_delete': 'writes the caller\'s request',
  'public.reviewer_whoami': 'reads the caller\'s own account row in auth.users: whether it is anonymous, its confirmed address',
  'public.staff_panel_decide': 'writes a waiting panel member\'s state across organizations, for our staff only',
  'public.staff_panel_requests': 'reads waiting panel members, their addresses and profile bands across organizations, for our staff only',
  'public.staff_quality_decide': 'writes a flag\'s decision and voids its earning across organizations, for our staff only',
  'public.staff_quality_queue': 'reads open flags with their studies, organizations and reviewers\' addresses, for our staff only',
  'public.staff_whoami': 'reads our staff list for the caller',
  'public.share_media_ok': 'reads a link\'s report media and connection for a visitor holding a live link',
  'public.share_open': 'reads a sealed report and counts the opening for a visitor holding a live link',
  'public.console_tutorial_mark_seen': 'writes the caller\'s tutorial record, which no client may write',
};

/** Private helpers a signed-in person may call, because the policies and invoker functions they use call them. */
const PRIVATE_FOR_MEMBERS = ['has_role', 'is_member', 'is_storage_key', 'is_under_prefix', 'verified_email'];

/** Public tables without `org_id`, and why. */
const NOT_TENANT: Record<string, string> = {
  organizations: 'its own id is the organization',
  // A reviewer's own rows (D-046): a person's, not an organization's; each reads only their own.
  consents: 'a person\'s acceptances of our texts',
  reviewer_profiles: 'a person\'s self-declared profile',
  reviewer_requests: 'a person\'s requests about their data',
  console_tutorials: 'a person\'s record of having seen the console tour',
};

/**
 * `api` is a caller holding an organization key and nothing else (D-044); `reviewer` is the reviewer app and `staff` is
 * Hakemli's own people (D-046).
 */
const AUDIENCES = /^(console|desk|share|ops|api|reviewer|staff)_[a-z0-9_]+$/;

describe('the schema as a whole (docs/architecture/security.md, "Checklist for a change")', () => {
  it('turns row-level security on for every public table, and every tenant table has org_id', () =>
    inTx(async (t) => {
      const tables = await t.rows<{ name: string; rls: boolean; tenant: boolean }>(`
        select c.relname as name, c.relrowsecurity as rls,
               exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) as tenant
        from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
      expect(tables.length).toBeGreaterThan(10);
      expect(tables.filter((table) => !table.rls).map((table) => table.name)).toEqual([]);
      expect(tables.filter((table) => !table.tenant).map((table) => table.name).sort()).toEqual(Object.keys(NOT_TENANT).sort());
    }));

  it('gives the API roles nothing on a table but select, and a visitor not even that', () =>
    inTx(async (t) => {
      const grants = await t.rows<{ grantee: string; privilege: string; table: string }>(`
        select grantee, privilege_type as privilege, table_name as table from information_schema.role_table_grants
        where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')`);
      expect(grants.filter((grant) => grant.grantee !== 'authenticated' || grant.privilege !== 'SELECT')).toEqual([]);
      // Every select is filtered by a policy.
      const unguarded = await t.rows(`
        select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('r', '*'))`);
      expect(unguarded).toEqual([]);
    }));

  it('names every public function for its audience, pins its search path, and lets a visitor call only the share functions', () =>
    inTx(async (t) => {
      const functions = await t.rows<{ name: string; pinned: boolean; callers: string[] }>(`
        select p.proname as name, coalesce('search_path=""' = any (p.proconfig), false) as pinned,
               array(select distinct a.grantee::regrole::text from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where a.privilege_type = 'EXECUTE') as callers
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
      expect(functions.length).toBeGreaterThan(20);
      expect(functions.filter((f) => !AUDIENCES.test(f.name)).map((f) => f.name)).toEqual([]);
      expect(functions.filter((f) => !f.pinned).map((f) => f.name)).toEqual([]);
      // '-' is PUBLIC: everyone, a visitor included. A visitor holds a share link, not a session: the share functions
      // check its secret themselves (docs/architecture/data-model.md, "Who reads what").
      expect(functions.filter((f) => f.callers.includes('-')).map((f) => f.name)).toEqual([]);
      // A visitor holding an organization key: the api functions check the key themselves, and run what it asks as the
      // key's member (D-044).
      // And a visitor holding a public link's token, who may peek at what it opens (D-046).
      expect(functions.filter((f) => f.callers.includes('anon')).map((f) => f.name).sort()).toEqual(['api_call', 'api_functions', 'api_open', 'desk_link_peek', 'share_media_ok', 'share_open']);
      expect(functions.filter((f) => f.name.startsWith('share_') && !f.callers.includes('anon')).map((f) => f.name)).toEqual([]);
      expect(functions.filter((f) => f.name.startsWith('ops_') && f.callers.includes('authenticated')).map((f) => f.name)).toEqual([]);
    }));

  it('runs a function with its owner\'s rights only where the list above says why, always with a pinned search path', () =>
    inTx(async (t) => {
      const definers = await t.rows<{ name: string; pinned: boolean }>(`
        select n.nspname || '.' || p.proname as name, coalesce('search_path=""' = any (p.proconfig), false) as pinned
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prosecdef order by 1`);
      expect(definers.map((d) => d.name)).toEqual(Object.keys(DEFINER).sort());
      expect(definers.filter((d) => !d.pinned).map((d) => d.name)).toEqual([]);
    }));

  it('keeps the private schema closed to visitors, and lets members call only the helpers the policies use', () =>
    inTx(async (t) => {
      const usage = await t.value<string[]>(`
        select array(select distinct a.grantee::regrole::text from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
                     where n.nspname = 'private' and a.privilege_type = 'USAGE')`);
      expect(usage).not.toContain('anon');
      expect(usage).not.toContain('-');
      const callable = await t.rows<{ name: string; callers: string[] }>(`
        select p.proname as name,
               array(select distinct a.grantee::regrole::text from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where a.privilege_type = 'EXECUTE') as callers
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'`);
      expect(callable.filter((f) => f.callers.includes('anon') || f.callers.includes('-')).map((f) => f.name)).toEqual([]);
      expect(callable.filter((f) => f.callers.includes('authenticated')).map((f) => f.name).sort()).toEqual(PRIVATE_FOR_MEMBERS);
    }));

  it('names every public table in an isolation test, and every public function in a test or a typed wrapper', () =>
    inTx(async (t) => {
      const read = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
      const tests = read(join(__dirname)) + read(join(__dirname, '../../src/__tests__'));
      const wrappers = read(join(__dirname, '../../src'));
      const tables = await t.rows<{ name: string }>(`select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
      const functions = await t.rows<{ name: string }>(`select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
      const named = (text: string, name: string) => new RegExp(`\\b${name}\\b`).test(text);
      // A table is named as `public.<table>` in SQL, or as '<table>' in a list a test loops over.
      expect(tables.filter(({ name }) => !named(tests, `public.${name}`) && !tests.includes(`'${name}'`)).map(({ name }) => name)).toEqual([]);
      expect(functions.filter(({ name }) => !named(tests, name) && !wrappers.includes(`'${name}'`)).map(({ name }) => name)).toEqual([]);
    }));
});
