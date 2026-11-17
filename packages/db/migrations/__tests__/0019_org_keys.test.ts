import { describe, expect, it } from 'vitest';
import { validateSpec } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { createDataset, listDatasets } from '../../src/datasets';
import { runImport } from '../../src/importer';
import { beginImport } from '../../src/datasets';
import { insight } from '../../src/insights';
import { createKey, keyClient, listKeys, openKey, revokeKey } from '../../src/keys';
import { DbError, type RpcClient } from '../../src/rpc';
import { getStudy, listStudies, publishStudy, saveStudy } from '../../src/studies';
import { inTx, type Person, type Tx } from '../../test/helpers';

const codeOf = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));
const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);

type World = { org: string; other: string; owner: Person; admin: Person; editor: Person; viewer: Person; boss: Person; connection: string };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const other = await t.org('rival');
  const owner = await t.memberOf(org, 'owner@acme.test', 'owner');
  const admin = await t.memberOf(org, 'admin@acme.test', 'admin');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
  const boss = await t.memberOf(other, 'boss@rival.test', 'owner');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Shots', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  return { org, other, owner, admin, editor, viewer, boss, connection };
}

/** The key's calls as a visitor holding only the key would make them. */
async function asKey(t: Tx, key: string): Promise<RpcClient> {
  await t.anon();
  return keyClient(t.rpc, key);
}

describe('an organization key', () => {
  it('is made by an owner or an admin, shown once and kept only as its hash', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const made = await createKey(t.rpc, w.org, { name: 'CI', role: 'editor', dailyLimit: 500 });
      expect(made.key).toMatch(/^hk_[0-9a-f]{64}$/);
      const [listed] = await listKeys(t.rpc, w.org);
      expect(listed).toMatchObject({ id: made.id, name: 'CI', role: 'editor', prefix: made.key.slice(0, 11), dailyLimit: 500, usedToday: 0, createdBy: 'admin@acme.test', lastUsedAt: null, revokedAt: null });
      await t.admin();
      const row = await t.value<string>(`select to_jsonb(k)::text from public.org_keys k where k.id = $1`, [made.id]);
      expect(row).not.toContain(made.key);
      expect(await t.value(`select hash = encode(sha256(convert_to($2, 'UTF8')), 'hex') from public.org_keys where id = $1`, [made.id, made.key])).toBe(true);
      expect(await t.count('public.audit_log', `action = 'key.create' and target = $1`, [made.id])).toBe(1);
      // Two keys are never the same.
      await t.as(w.owner);
      expect((await createKey(t.rpc, w.org, { name: 'CI 2', role: 'viewer' })).key).not.toBe(made.key);
    }));

  it('is made by nobody else, and only with a role a key may have', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const made = await createKey(t.rpc, w.org, { name: 'CI', role: 'editor' });
      for (const person of [w.editor, w.viewer]) {
        await t.as(person);
        expect(await codeOf(createKey(t.rpc, w.org, { name: 'x', role: 'viewer' }))).toBe('forbidden');
        // The list answers as for no key at all, and none can be revoked.
        expect(await listKeys(t.rpc, w.org)).toEqual([]);
        expect(await codeOf(revokeKey(t.rpc, made.id))).toBe('forbidden');
      }
      await t.as(w.boss);
      expect(await listKeys(t.rpc, w.org)).toEqual([]);
      expect(await codeOf(revokeKey(t.rpc, made.id))).toBe('forbidden');
      await t.as(w.admin);
      expect((await listKeys(t.rpc, w.org)).map((key) => key.revokedAt)).toEqual([null]);
      expect(await codeOf(createKey(t.rpc, w.other, { name: 'x', role: 'viewer' }))).toBe('forbidden');
      for (const role of ['admin', 'owner'] as never[]) expect(await codeOf(createKey(t.rpc, w.org, { name: 'x', role }))).toBe('invalid');
      expect(await codeOf(createKey(t.rpc, w.org, { name: ' ', role: 'viewer' }))).toBe('invalid');
      expect(await codeOf(createKey(t.rpc, w.org, { name: 'x'.repeat(81), role: 'viewer' }))).toBe('invalid');
      expect(await codeOf(createKey(t.rpc, w.org, { name: 'x', role: 'viewer', dailyLimit: 0 }))).toBe('invalid');
      expect(await codeOf(createKey(t.rpc, w.org, { name: 'x', role: 'viewer', dailyLimit: 100_001 }))).toBe('invalid');
      for (const missing of [{ p_name: null }, { p_role: null }, { p_daily_limit: null }]) {
        expect((await t.rpc.rpc('console_key_create', { p_org: w.org, p_name: 'x', p_role: 'viewer', p_daily_limit: 10, ...missing })).error?.code).toBe('22023');
      }
      // At the edges, a key is made.
      expect((await createKey(t.rpc, w.org, { name: 'x'.repeat(80), role: 'viewer', dailyLimit: 100_000 })).key).toMatch(/^hk_/);
      expect((await createKey(t.rpc, w.org, { name: 'y', role: 'viewer', dailyLimit: 1 })).key).toMatch(/^hk_/);
    }));

  it('acts as a member with its role, in its own organization and nowhere else', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const editorKey = (await createKey(t.rpc, w.org, { name: 'writer', role: 'editor' })).key;
      const viewerKey = (await createKey(t.rpc, w.org, { name: 'reader', role: 'viewer' })).key;

      const writer = await asKey(t, editorKey);
      const made = await createDataset(writer, w.org, w.connection, 'Via key');
      expect((await listDatasets(writer, w.org)).map((d) => d.name)).toEqual(['Via key']);
      expect(await openKey(t.rpc, editorKey)).toMatchObject({ org: w.org, slug: 'acme', role: 'editor', name: 'writer' });

      const reader = await asKey(t, viewerKey);
      expect((await listDatasets(reader, w.org)).map((d) => d.id)).toEqual([made]);
      expect(await codeOf(createDataset(reader, w.org, w.connection, 'Not mine to make'))).toBe('forbidden');

      // Another organization is closed to it: refused where a person outside it is refused, and no row of it is seen.
      await t.as(w.boss);
      const theirs = await saveConnection(t.rpc, w.other, { name: 'Theirs', bucket: 'rival-bucket', region: 'eu-central-1', prefix: 'x', roleArn: null });
      await createDataset(t.rpc, w.other, theirs, 'Theirs');
      const spec = { name: 'Theirs', dataset: 'theirs', slice: {}, form: { preset: 'binary' } };
      const checked = validateSpec(spec);
      if (!checked.ok) throw new Error('refused');
      await saveStudy(t.rpc, w.other, { spec, form: checked.form });
      const rival = await asKey(t, editorKey);
      expect(await codeOf(listDatasets(rival, w.other))).toBe('forbidden');
      expect(await listStudies(rival, w.other)).toEqual([]);
      expect(await codeOf(createDataset(rival, w.other, theirs, 'Mine there'))).toBe('forbidden');
    }));

  it('is refused when it is not a live key, and for anything off its list', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const made = await createKey(t.rpc, w.org, { name: 'CI', role: 'editor' });
      await t.anon();
      expect(await codeOf(openKey(t.rpc, 'hk_' + '0'.repeat(64)))).toBe('signed_out');
      expect(await codeOf(openKey(t.rpc, 'not a key'))).toBe('signed_out');
      const client = keyClient(t.rpc, made.key);
      // Members, invitations, keys, reports and the desk are not a key's.
      for (const fn of ['console_members', 'console_invite', 'console_key_create', 'console_keys', 'console_report_publish', 'desk_queue', 'desk_submit', 'console_connection_save', 'ops_org_create', 'pg_sleep']) {
        expect((await client.rpc(fn, {})).error?.code, fn).toBe('42501');
      }
      // An argument the function does not take, or arguments not by name.
      const raw = async (args: unknown) => (await t.rpc.rpc('api_call', { p_key: made.key, p_function: 'console_datasets', p_args: args })).error?.code ?? null;
      expect(await raw({ p_org: w.org, p_extra: 1 })).toBe('22023');
      expect(await raw([w.org])).toBe('22023');
      expect(await raw('p_org')).toBe('22023');
      // No arguments, or one short: the function's own inputs are what is missing.
      expect(await raw(null)).toBe('22023');
      expect(await raw({})).toBe('22023');
      // Named, a null is the function's to judge.
      expect(await raw({ p_org: null })).toBe('42501');
      // No listed function has a default, so "every input named" is the whole rule.
      await t.admin();
      expect(await t.value(`select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (public.api_functions()) and p.pronargdefaults > 0`)).toBe(0);
      expect(await raw({ p_org: w.org })).toBeNull();
      // Revoked, it stops at once.
      await t.as(w.admin);
      await revokeKey(t.rpc, made.id);
      expect((await listKeys(t.rpc, w.org))[0]?.revokedAt).not.toBeNull();
      expect(await t.count('public.audit_log', `action = 'key.revoke' and target = $1`, [made.id])).toBe(1);
      expect(await codeOf(listDatasets(await asKey(t, made.key), w.org))).toBe('signed_out');
      // A revoked key goes below the live ones, however new it is; the newest first within each.
      await t.as(w.admin);
      const older = await createKey(t.rpc, w.org, { name: 'Older', role: 'viewer' });
      const newer = await createKey(t.rpc, w.org, { name: 'Newer', role: 'viewer' });
      await revokeKey(t.rpc, newer.id);
      // One transaction has one `now()`: give the keys the hours they would have had.
      await t.admin();
      for (const [id, hours] of [[made.id, 3], [older.id, 2], [newer.id, 1]] as const) await t.value(`update public.org_keys set created_at = now() - make_interval(hours => $2) where id = $1`, [id, hours]);
      await t.as(w.admin);
      expect((await listKeys(t.rpc, w.org)).map((key) => key.id)).toEqual([older.id, newer.id, made.id]);
      // Its member is no member any more, even to a session that somehow carried its id.
      await t.admin();
      const member = await t.value<string>(`select member_id::text from public.org_keys where id = $1`, [made.id]);
      await t.as({ id: member, email: '' } as Person);
      expect(await t.value(`select private.is_member($1)`, [w.org])).toBe(false);
      expect(await t.value(`select private.has_role($1, 'viewer')`, [w.org])).toBe(false);
    }));

  it('counts its calls a day and stops over its budget, and leaves the caller as it came', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const made = await createKey(t.rpc, w.org, { name: 'Small', role: 'viewer', dailyLimit: 3 });
      const client = await asKey(t, made.key);
      for (let call = 0; call < 3; call += 1) await listDatasets(client, w.org);
      expect(await codeOf(listDatasets(client, w.org))).toBe('over_budget');
      // After a call the visitor is a visitor again, with no one's identity.
      expect(await t.value(`select current_user`)).toBe('anon');
      expect(await t.value(`select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')`)).toBe('');
      // Yesterday's calls are yesterday's: they neither count today nor spend today's budget.
      await t.admin();
      await t.value(`insert into public.org_key_days (key_id, org_id, day, calls) values ($1, $2, (now() at time zone 'utc')::date - 1, 50)`, [made.id, w.org]);
      await t.as(w.admin);
      // A refused call rolls back with its count: three were made.
      expect((await listKeys(t.rpc, w.org))[0]).toMatchObject({ usedToday: 3 });
      expect((await listKeys(t.rpc, w.org))[0]?.lastUsedAt).not.toBeNull();
      // The keys and their days are the organization's admins' to read, and nobody else's.
      const seen = async () => [await t.value<number>(`select count(*)::int from public.org_keys`), await t.value<number>(`select count(*)::int from public.org_key_days`)];
      expect(await seen()).toEqual([1, 2]);
      for (const person of [w.editor, w.viewer, w.boss]) {
        await t.as(person);
        expect(await seen()).toEqual([0, 0]);
      }
    }));

  it('leaves its changes in the audit log under its own member, never a person\'s', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const made = await createKey(t.rpc, w.org, { name: 'CI', role: 'editor' });
      const dataset = await createDataset(await asKey(t, made.key), w.org, w.connection, 'Via key');
      await t.admin();
      const actor = await t.value<string>(`select actor_id::text from public.audit_log where target = $1`, [dataset]);
      expect(actor).toBe(await t.value<string>(`select member_id::text from public.org_keys where id = $1`, [made.id]));
      expect(await t.count('auth.users', `id = $1`, [actor])).toBe(0);
    }));
});

describe('a study made and read with a key', () => {
  it('goes from a manifest to results as with a person\'s session', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.admin);
      const made = await createKey(t.rpc, w.org, { name: 'Agent', role: 'editor' });
      const agent = await asKey(t, made.key);
      const dataset = await createDataset(agent, w.org, w.connection, 'Texts');
      const bytes = manifest(['p1', 'p2', 'p3'].map((id, index) => ({ id, output: [{ type: 'text', text: String(index) }] })));
      const imported = await runImport(agent, await beginImport(agent, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length }), read(bytes));
      expect(imported).toMatchObject({ imported: 3 });
      const spec = { name: 'İyi mi', dataset: 'texts', slice: {}, form: { preset: 'binary' } };
      const checked = validateSpec(spec);
      if (!checked.ok) throw new Error('refused');
      const study = await saveStudy(agent, w.org, { spec, form: checked.form });
      expect(await publishStudy(agent, study)).toMatchObject({ tasks: 3 });
      expect((await getStudy(agent, study))?.status).toBe('published');
      // Nobody has answered yet; the results are there to read, with nothing in them.
      expect((await insight(agent, { study, question: 'verdict', measure: 'share' })).rows).toEqual([]);
    }));
});
