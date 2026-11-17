import { describe, expect, it } from 'vitest';
import { hashToken, newToken } from '@hakemli/core/node';
import { removeConnection, saveConnection } from '../../src/connections';
import { createShareLink, listReports, openShared, publishReport, removeReport, revokeShareLink, sharedMedia, type ReportInput } from '../../src/reports';
import { DbError } from '../../src/rpc';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

type World = { org: string; owner: Person; editor: Person; viewer: Person; connection: string };

const HASH = `sha256-${'A'.repeat(43)}=`;
const report = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  slug: 'eval-kasim',
  title: 'Kasım değerlendirmesi',
  sealed: 'c2VhbGVk',
  scriptHashes: [HASH],
  sizeBytes: 1200,
  connectionId: null,
  keys: [],
  ...overrides,
});

async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const owner = await t.memberOf(org, `owner@${slug}.test`, 'owner');
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const viewer = await t.memberOf(org, `viewer@${slug}.test`, 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  return { org, owner, editor, viewer, connection };
}

const code = async (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

/** A live link to a report, made as the web server makes one: the secret here, its hash in the database. */
async function link(t: Tx, w: World, reportId: string, days = 30, recipient = 'Ayşe, Pazarlama') {
  await t.as(w.editor);
  const token = newToken();
  const made = await createShareLink(t.rpc, reportId, { tokenHash: hashToken(token), recipient, days });
  return { token, ...made };
}

describe('reports (0009)', () => {
  it('publishes for editors and up, and replaces a report under the same slug while its links keep working', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.viewer);
      expect(await code(publishReport(t.rpc, w.org, report()))).toBe('forbidden');

      await t.as(w.editor);
      const first = await publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['exports/a.mp4', 'exports/b.png'] }));
      const { token } = await link(t, w, first);
      const again = await publishReport(t.rpc, w.org, report({ title: 'Kasım, son hali', sealed: 'eWVuaQ==', connectionId: w.connection, keys: ['exports/c.mp4'] }));
      expect(again).toBe(first);
      expect(await t.count('public.reports', 'org_id = $1', [w.org])).toBe(1);

      await t.anon();
      const opened = await openShared(t.rpc, token);
      expect(opened).toMatchObject({ orgId: w.org, slug: 'eval-kasim', sealed: 'eWVuaQ==', scriptHashes: [HASH], buckets: [{ bucket: 'example-bucket', region: 'eu-central-1' }] });
      // The media list is the new report's, not the old one's.
      expect(await sharedMedia(t.rpc, token, 'exports/c.mp4')).toMatchObject({ id: w.connection, bucket: 'example-bucket', prefix: 'exports' });
      expect(await sharedMedia(t.rpc, token, 'exports/a.mp4')).toBeNull();
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'report.published' and org_id = $1`, [w.org])).toBe(2);
    }));

  it('takes only keys under the report\'s connection, and refuses a report that breaks the rules', () =>
    inTx(async (t) => {
      const w = await world(t);
      const other = await world(t, 'other');
      await t.as(w.editor);
      expect(await code(publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['elsewhere/a.mp4'] })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['exports/../a.mp4'] })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ keys: ['exports/a.mp4'] })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ connectionId: other.connection, keys: ['exports/a.mp4'] })))).toBe('not_found');
      expect(await code(publishReport(t.rpc, w.org, report({ slug: 'Kasım' })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ title: ' boşluklu ' })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ scriptHashes: ["'unsafe-inline'"] })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ sealed: '' })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ sizeBytes: 0 })))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, report({ studyId: '00000000-0000-4000-8000-000000000000' })))).toBe('not_found');
      // A report without media needs no connection.
      expect(await publishReport(t.rpc, w.org, report())).toMatch(/^[0-9a-f-]{36}$/);
    }));

  it('opens a live link and counts it; an unknown, malformed, expired or revoked link opens nothing and counts nothing', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, report());
      const live = await link(t, w, id);
      const expired = await link(t, w, id);
      const revoked = await link(t, w, id);
      await t.admin();
      await t.rows(`update public.share_links set expires_at = now() - interval '1 second' where id = $1`, [expired.id]);
      await t.as(w.editor);
      await revokeShareLink(t.rpc, revoked.id);

      await t.anon();
      expect(await openShared(t.rpc, live.token)).not.toBeNull();
      expect(await openShared(t.rpc, live.token)).not.toBeNull();
      for (const token of [newToken(), 'not-a-token', `${live.token.slice(0, 42)}!`, expired.token, revoked.token, '']) {
        expect(await openShared(t.rpc, token)).toBeNull();
      }
      await t.admin();
      const counts = await t.rows<{ id: string; opens: number; first: boolean; last: boolean }>(
        `select id, opens, first_opened_at is not null as first, last_opened_at >= first_opened_at as last from public.share_links where report_id = $1`,
        [id],
      );
      expect(Object.fromEntries(counts.map((row) => [row.id, row.opens]))).toEqual({ [live.id]: 2, [expired.id]: 0, [revoked.id]: 0 });
      expect(counts.find((row) => row.id === live.id)).toMatchObject({ first: true, last: true });

      // A secret of the wrong shape opens nothing even when its hash is stored: the shape is checked before the hash.
      await t.as(w.editor);
      const odd = await createShareLink(t.rpc, id, { tokenHash: hashToken('not-a-token'), recipient: 'Biçimsiz', days: 1 });
      await t.anon();
      expect(await openShared(t.rpc, 'not-a-token')).toBeNull();
      expect(await sharedMedia(t.rpc, 'not-a-token', 'exports/a.mp4')).toBeNull();
      await t.admin();
      expect(await t.value(`select opens from public.share_links where id = $1`, [odd.id])).toBe(0);
    }));

  it('signs, for a live link, only the objects its report shows', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['exports/a.mp4', 'exports/b/c.png'] }));
      const other = await publishReport(t.rpc, w.org, report({ slug: 'baska-rapor', connectionId: w.connection, keys: ['exports/z.mp4'] }));
      const live = await link(t, w, id);
      const dead = await link(t, w, id);
      await revokeShareLink(t.rpc, dead.id);
      await link(t, w, other);

      await t.anon();
      expect(await sharedMedia(t.rpc, live.token, 'exports/b/c.png')).toEqual({ id: w.connection, provider: 's3', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null, externalId: expect.any(String) });
      // Another report's object, an object of no report, a malformed key, a dead or unknown link: nothing.
      expect(await sharedMedia(t.rpc, live.token, 'exports/z.mp4')).toBeNull();
      expect(await sharedMedia(t.rpc, live.token, 'exports/d.mp4')).toBeNull();
      expect(await sharedMedia(t.rpc, live.token, 'exports/../a.mp4')).toBeNull();
      expect(await sharedMedia(t.rpc, dead.token, 'exports/a.mp4')).toBeNull();
      expect(await sharedMedia(t.rpc, newToken(), 'exports/a.mp4')).toBeNull();
      // Checking media counts no opening.
      await t.admin();
      expect(await t.value(`select opens from public.share_links where id = $1`, [live.id])).toBe(0);
    }));

  it('makes links of 1 to 90 days for editors and up, and revokes a link once', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, report());
      const hash = hashToken(newToken());
      await t.as(w.viewer);
      expect(await code(createShareLink(t.rpc, id, { tokenHash: hash, recipient: 'Ayşe', days: 30 }))).toBe('forbidden');
      await t.as(w.editor);
      for (const input of [
        { tokenHash: hash, recipient: 'Ayşe', days: 0 },
        { tokenHash: hash, recipient: 'Ayşe', days: 91 },
        { tokenHash: hash, recipient: ' ', days: 30 },
        { tokenHash: 'abc', recipient: 'Ayşe', days: 30 },
        { tokenHash: newToken(), recipient: 'Ayşe', days: 30 },
      ]) {
        expect(await code(createShareLink(t.rpc, id, input))).toBe('invalid');
      }
      const made = await createShareLink(t.rpc, id, { tokenHash: hash, recipient: 'Ayşe', days: 90 });
      const days = await t.value<number>(`select extract(epoch from expires_at - created_at) / 86400 from public.share_links where id = $1`, [made.id]);
      expect(Math.round(days)).toBe(90);
      // The same secret twice would be two links to one door.
      expect(await code(createShareLink(t.rpc, id, { tokenHash: hash, recipient: 'Mehmet', days: 30 }))).toBe('conflict');

      await t.as(w.viewer);
      expect(await code(revokeShareLink(t.rpc, made.id))).toBe('forbidden');
      await t.as(w.editor);
      await revokeShareLink(t.rpc, made.id);
      const first = await t.value<string>(`select revoked_at::text from public.share_links where id = $1`, [made.id]);
      await revokeShareLink(t.rpc, made.id);
      expect(await t.value<string>(`select revoked_at::text from public.share_links where id = $1`, [made.id])).toBe(first);
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'link.revoked' and target = $1`, [made.id])).toBe(1);
      expect(await t.count('public.audit_log', `action = 'link.created' and target = $1`, [made.id])).toBe(1);
    }));

  it('lists an organization\'s reports and links to its members, never the document or a link\'s hash, and nothing to anyone else', () =>
    inTx(async (t) => {
      const w = await world(t);
      const other = await world(t, 'other');
      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['exports/a.mp4', 'exports/b.mp4'] }));
      const made = await link(t, w, id, 7, 'Mehmet, Satış');

      await t.as(w.viewer);
      const [listed] = await listReports(t.rpc, w.org);
      expect(listed).toMatchObject({
        id,
        slug: 'eval-kasim',
        title: 'Kasım değerlendirmesi',
        kind: 'html',
        sizeBytes: 1200,
        scripts: 1,
        media: 2,
        connection: { id: w.connection, name: 'Videos' },
        publishedBy: 'editor@acme.test',
      });
      expect(listed?.links).toEqual([
        expect.objectContaining({ id: made.id, recipient: 'Mehmet, Satış', createdBy: 'editor@acme.test', revokedAt: null, opens: 0, firstOpenedAt: null }),
      ]);
      const raw = JSON.stringify(await t.rpc.rpc('console_reports', { p_org: w.org }));
      expect(raw).not.toContain('c2VhbGVk');
      expect(raw).not.toContain(hashToken(made.token));

      // A member reads the rows, but not the sealed column nor the hash.
      expect(await t.count('public.reports')).toBe(1);
      expect(await t.count('public.report_media')).toBe(2);
      expect(await t.count('public.share_links')).toBe(1);
      expect(await t.errorOf(`select sealed from public.reports`)).toBe(DENIED);
      expect(await t.errorOf(`select token_hash from public.share_links`)).toBe(DENIED);

      // Another organization's member sees none of it, and may not list or touch it.
      await t.as(other.owner);
      expect(await code(listReports(t.rpc, w.org))).toBe('forbidden');
      expect(await t.count('public.reports')).toBe(0);
      expect(await t.count('public.report_media')).toBe(0);
      expect(await t.count('public.share_links')).toBe(0);
      expect(await code(revokeShareLink(t.rpc, made.id))).toBe('forbidden');
      expect(await code(removeReport(t.rpc, id))).toBe('forbidden');
      expect(await code(createShareLink(t.rpc, id, { tokenHash: hashToken(newToken()), recipient: 'x', days: 1 }))).toBe('forbidden');

      // A visitor reads no table and calls no console function.
      await t.anon();
      for (const table of ['reports', 'report_media', 'share_links']) expect(await t.errorOf(`select 1 from public.${table}`)).toBe(DENIED);
      expect(await t.errorOf(`select public.console_reports($1)`, [w.org])).toBe(DENIED);
      expect(await t.errorOf(`select private.live_link($1)`, [made.token])).toBe(DENIED);
    }));

  it('removes a report with its links and media, and keeps a connection a report still shows media from', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['exports/a.mp4'] }));
      const made = await link(t, w, id);

      // Removing the connection is refused when the transaction's keys are checked.
      await removeConnection(t.rpc, w.connection);
      expect(await t.errorOf('set constraints all immediate')).toBe('23503');
      await t.rows('set constraints all deferred');

      await t.as(w.viewer);
      expect(await code(removeReport(t.rpc, id))).toBe('forbidden');
      await t.as(w.editor);
      await removeReport(t.rpc, id);
      await t.admin();
      expect(await t.count('public.reports', 'id = $1', [id])).toBe(0);
      expect(await t.count('public.report_media', 'report_id = $1', [id])).toBe(0);
      expect(await t.count('public.share_links', 'id = $1', [made.id])).toBe(0);
      await t.anon();
      expect(await openShared(t.rpc, made.token)).toBeNull();
    }));

  it('lets removing an organization take its reports and connections together', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, report({ connectionId: w.connection, keys: ['exports/a.mp4'] }));
      await link(t, w, id);
      await t.admin();
      await t.rows('delete from public.organizations where id = $1', [w.org]);
      expect(await t.errorOf('set constraints all immediate')).toBeNull();
      expect(await t.count('public.reports', 'id = $1', [id])).toBe(0);
    }));
});
