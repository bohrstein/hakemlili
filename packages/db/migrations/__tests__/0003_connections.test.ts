import { describe, expect, it } from 'vitest';
import { DENIED, inTx, type Tx } from '../../test/helpers';

const INVALID = '22023';
const CHECK = '23514';
const DUPLICATE = '23505';
const MISSING = 'P0002';

/** A connection of `org`, made the way the console makes it: by a member who may. */
async function connection(t: Tx, org: string, name = 'exports', prefix = 'exports/2026'): Promise<string> {
  const editor = await t.memberOf(org, `editor-${name}-${org.slice(0, 8)}@example.com`, 'editor');
  await t.as(editor);
  const id = await t.value<string>(`select public.console_connection_save($1, null, $2, 'example-bucket', 'eu-central-1', $3, null)`, [org, name, prefix]);
  await t.admin();
  return id;
}

describe('who can read connections', () => {
  it('shows a member their organization\'s connections and nothing of another', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const globex = await t.org('globex');
      await connection(t, acme, 'acme-data');
      await connection(t, globex, 'globex-data');
      const viewer = await t.memberOf(acme, 'viewer@example.com', 'viewer');
      await t.as(viewer);
      expect((await t.rows<{ name: string }>(`select name from public.connections`)).map((r) => r.name)).toEqual(['acme-data']);
      expect((await t.rows<{ name: string }>(`select name from public.console_connections($1)`, [acme])).map((r) => r.name)).toEqual(['acme-data']);
      expect(await t.errorOf(`select * from public.console_connections($1)`, [globex])).toBe(DENIED);
    }));

  it('answers nothing for one connection of another organization', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const globex = await t.org('globex');
      const theirs = await connection(t, globex);
      const owner = await t.memberOf(acme, 'owner@example.com', 'owner');
      await t.as(owner);
      expect(await t.count(`public.console_connection('${theirs}')`)).toBe(0);
    }));

  it('gives a visitor without a session no table and no function', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      await t.anon();
      expect(await t.errorOf(`select * from public.connections`)).toBe(DENIED);
      expect(await t.errorOf(`select * from public.console_connections($1)`, [acme])).toBe(DENIED);
      expect(await t.errorOf(`select public.console_media_grant($1, array['exports/2026/a.mp4'])`, [id])).toBe(DENIED);
    }));

  it('makes the external id itself, unique per connection, and never lets a member write a row directly', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const first = await connection(t, acme, 'one');
      const second = await connection(t, acme, 'two');
      const ids = await t.rows<{ external_id: string }>(`select external_id from public.connections where id = any($1)`, [[first, second]]);
      expect(ids.every((r) => /^hk_[0-9a-f]{32}$/.test(r.external_id))).toBe(true);
      expect(new Set(ids.map((r) => r.external_id)).size).toBe(2);
      const owner = await t.memberOf(acme, 'owner@example.com', 'owner');
      await t.as(owner);
      expect(await t.errorOf(`insert into public.connections (org_id, name, bucket, region, prefix) values ($1, 'x', 'example-bucket', 'eu-central-1', 'x')`, [acme])).toBe(DENIED);
      expect(await t.errorOf(`update public.connections set external_id = 'hk_chosen_by_a_member_000' where id = $1`, [first])).toBe(DENIED);
      expect(await t.errorOf(`delete from public.connections where id = $1`, [first])).toBe(DENIED);
    }));
});

describe('saving a connection', () => {
  it('lets editors and up create and change one, and nobody below', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const viewer = await t.memberOf(acme, 'viewer@example.com', 'viewer');
      const editor = await t.memberOf(acme, 'editor@example.com', 'editor');
      await t.as(viewer);
      expect(await t.errorOf(`select public.console_connection_save($1, null, 'x', 'example-bucket', 'eu-central-1', 'x', null)`, [acme])).toBe(DENIED);
      await t.as(editor);
      const id = await t.value<string>(`select public.console_connection_save($1, null, 'Videos', 'Example-Bucket ', 'eu-central-1', 'exports/2026/', null)`, [acme]);
      const row = await t.rows<{ bucket: string; prefix: string }>(`select bucket, prefix from public.console_connection($1)`, [id]);
      // Trimmed, lower case, without the trailing slash.
      expect(row[0]).toMatchObject({ bucket: 'example-bucket', prefix: 'exports/2026' });
      await t.as(viewer);
      expect(await t.errorOf(`select public.console_connection_save($1, $2, 'y', 'example-bucket', 'eu-central-1', 'x', null)`, [acme, id])).toBe(DENIED);
    }));

  it('cannot change a connection of another organization, even by naming one\'s own', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const globex = await t.org('globex');
      const theirs = await connection(t, globex);
      const owner = await t.memberOf(acme, 'owner@example.com', 'owner');
      await t.as(owner);
      expect(await t.errorOf(`select public.console_connection_save($1, $2, 'mine now', 'example-bucket', 'eu-central-1', 'x', null)`, [acme, theirs])).toBe(MISSING);
      expect(await t.errorOf(`select public.console_connection_save($1, $2, 'mine now', 'example-bucket', 'eu-central-1', 'x', null)`, [globex, theirs])).toBe(DENIED);
      expect(await t.errorOf(`select public.console_connection_remove($1)`, [theirs])).toBe(DENIED);
    }));

  it.each([
    ['a bucket that breaks the naming rules', `'x', 'Bad_Bucket', 'eu-central-1', 'a', null`],
    ['a bucket that looks like an address', `'x', '192.168.1.1', 'eu-central-1', 'a', null`],
    ['a region outside the standard partition', `'x', 'example-bucket', 'cn-north-1', 'a', null`],
    ['no prefix: a whole bucket', `'x', 'example-bucket', 'eu-central-1', '', null`],
    ['a prefix that climbs out', `'x', 'example-bucket', 'eu-central-1', 'a/../b', null`],
    ['a prefix with a scheme', `'x', 'example-bucket', 'eu-central-1', 'https://evil', null`],
    ['a role whose name does not start with hakemli-', `'x', 'example-bucket', 'eu-central-1', 'a', 'arn:aws:iam::123456789012:role/admin'`],
    ['an empty name', `' ', 'example-bucket', 'eu-central-1', 'a', null`],
  ])('refuses %s', (_name, args) =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const editor = await t.memberOf(acme, 'editor@example.com', 'editor');
      await t.as(editor);
      expect(await t.errorOf(`select public.console_connection_save($1, null, ${args})`, [acme])).toBe(CHECK);
    }));

  it('keeps names unique within an organization, not across them', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const globex = await t.org('globex');
      await connection(t, acme, 'videos');
      await connection(t, globex, 'videos');
      const editor = await t.memberOf(acme, 'second-editor@example.com', 'editor');
      await t.as(editor);
      expect(await t.errorOf(`select public.console_connection_save($1, null, 'videos', 'example-bucket', 'eu-central-1', 'x', null)`, [acme])).toBe(DUPLICATE);
    }));

  it('keeps the external id when the connection changes, and forgets the last check when the place changes', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      const editor = await t.memberOf(acme, 'editor@example.com', 'editor');
      await t.as(editor);
      const before = await t.value<string>(`select external_id from public.console_connection($1)`, [id]);
      await t.rows(`select public.console_connection_checked($1, '{"ok": true, "passed": ["credentials"]}')`, [id]);
      await t.rows(`select public.console_connection_save($1, $2, 'renamed', 'example-bucket', 'eu-central-1', 'exports/2026', 'arn:aws:iam::123456789012:role/hakemli-reader')`, [acme, id]);
      expect(await t.value(`select last_check is not null from public.console_connection($1)`, [id])).toBe(true);
      await t.rows(`select public.console_connection_save($1, $2, 'renamed', 'example-bucket', 'eu-central-1', 'exports/2027', null)`, [acme, id]);
      expect(await t.value(`select last_check is null and checked_at is null from public.console_connection($1)`, [id])).toBe(true);
      expect(await t.value(`select external_id from public.console_connection($1)`, [id])).toBe(before);
    }));

  it('writes who created, changed and removed a connection into the audit log', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      const editor = await t.memberOf(acme, 'editor@example.com', 'editor');
      await t.as(editor);
      await t.rows(`select public.console_connection_save($1, $2, 'renamed', 'example-bucket', 'eu-central-1', 'exports/2026', null)`, [acme, id]);
      await t.rows(`select public.console_connection_remove($1)`, [id]);
      await t.admin();
      const actions = await t.rows<{ action: string }>(`select action from public.audit_log where target = $1 order by id`, [id]);
      expect(actions.map((r) => r.action)).toEqual(['connection.created', 'connection.updated', 'connection.removed']);
    }));
});

describe('recording a check', () => {
  it('keeps only the known fields, and only names the connector uses', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      const editor = await t.memberOf(acme, 'editor@example.com', 'editor');
      await t.as(editor);
      await t.rows(`select public.console_connection_checked($1, $2)`, [
        id,
        { ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials', 'list'], reason: 'free text', sampleKey: 'exports/2026/a.mp4' },
      ]);
      const check = await t.value<Record<string, unknown>>(`select last_check from public.console_connection($1)`, [id]);
      expect(check).toEqual({ ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials', 'list'], skipped: [] });
    }));

  it.each([
    ['no ok', { passed: [] }],
    ['an unknown check', { ok: true, passed: ['teleport'] }],
    ['a failure without a reason', { ok: false, failed: 'cors', passed: [] }],
    ['an unknown reason', { ok: false, failed: 'cors', code: 'made_up', passed: [] }],
  ])('refuses a result with %s', (_name, result) =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      const editor = await t.memberOf(acme, 'editor@example.com', 'editor');
      await t.as(editor);
      expect(await t.errorOf(`select public.console_connection_checked($1, $2)`, [id, result])).toBe(INVALID);
    }));

  it('is for editors and up of the connection\'s own organization', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const globex = await t.org('globex');
      const id = await connection(t, acme);
      const viewer = await t.memberOf(acme, 'viewer@example.com', 'viewer');
      const stranger = await t.memberOf(globex, 'owner@example.net', 'owner');
      for (const person of [viewer, stranger]) {
        await t.as(person);
        expect(await t.errorOf(`select public.console_connection_checked($1, '{"ok": true}')`, [id])).toBe(DENIED);
      }
    }));
});

describe('media grant', () => {
  it('grants a member the keys under their connection\'s prefix and leaves the rest out', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme, 'videos', 'exports/2026');
      const viewer = await t.memberOf(acme, 'viewer@example.com', 'viewer');
      await t.as(viewer);
      const grant = await t.value<{ connection: Record<string, unknown>; keys: string[] }>(`select public.console_media_grant($1, $2)`, [
        id,
        ['exports/2026/b.png', 'exports/2026/a.mp4', 'exports/2026/a.mp4', 'exports/20269/c.mp4', 'other/d.mp4', 'exports/2026', 'exports/2026/../x', '/exports/2026/e.mp4'],
      ]);
      expect(grant.keys).toEqual(['exports/2026/a.mp4', 'exports/2026/b.png']);
      expect(grant.connection).toMatchObject({ id, bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports/2026', role_arn: null });
      expect(grant.connection.external_id).toMatch(/^hk_/);
    }));

  it('answers nothing for a connection of another organization, whatever the key', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const globex = await t.org('globex');
      const theirs = await connection(t, globex, 'theirs', 'exports/2026');
      const owner = await t.memberOf(acme, 'owner@example.com', 'owner');
      await t.as(owner);
      expect(await t.value(`select public.console_media_grant($1, array['exports/2026/a.mp4'])`, [theirs])).toBeNull();
    }));

  it('answers nothing for a member who belongs nowhere, and for a connection that does not exist', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      const nobody = await t.person('nobody@example.com');
      await t.as(nobody);
      expect(await t.value(`select public.console_media_grant($1, array['exports/2026/a.mp4'])`, [id])).toBeNull();
      expect(await t.value(`select public.console_media_grant(gen_random_uuid(), array['exports/2026/a.mp4'])`)).toBeNull();
    }));

  it('takes one to a hundred keys at a time', () =>
    inTx(async (t) => {
      const acme = await t.org('acme');
      const id = await connection(t, acme);
      const viewer = await t.memberOf(acme, 'viewer@example.com', 'viewer');
      await t.as(viewer);
      expect(await t.errorOf(`select public.console_media_grant($1, array[]::text[])`, [id])).toBe(INVALID);
      expect(await t.errorOf(`select public.console_media_grant($1, $2)`, [id, Array.from({ length: 101 }, (_, i) => `exports/2026/${i}.png`)])).toBe(INVALID);
      expect(await t.errorOf(`select public.console_media_grant($1, $2)`, [id, Array.from({ length: 100 }, (_, i) => `exports/2026/${i}.png`)])).toBeNull();
    }));
});

describe('storage keys in SQL', () => {
  it('agree with the rules of core on the cases that matter', () =>
    inTx(async (t) => {
      const valid = ['exports/a.mp4', 'a', 'a b/c d.png', 'ünicode/şehir.jpg'];
      const invalid = ['', '/a', 'a/', 'a//b', 'a/../b', './a', 'a/.', 'a\\b', 'a?b', 'a#b', 'https://x/y', 'a%2fb', 'a%2E%2E/b', 'a\tb', 'x'.repeat(1025)];
      for (const key of valid) expect(await t.value(`select private.is_storage_key($1)`, [key])).toBe(true);
      for (const key of invalid) expect(await t.value(`select private.is_storage_key($1)`, [key])).toBe(false);
    }));
});
