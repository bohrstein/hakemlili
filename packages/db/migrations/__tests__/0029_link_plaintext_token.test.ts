import { describe, expect, it } from 'vitest';
import { newToken } from '@hakemli/core/node';
import { createShareLink, listReports, openShared, publishReport, type ReportInput } from '../../src/reports';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

type World = { org: string; editor: Person; viewer: Person };

const report = (): ReportInput => ({
  slug: 'token-test',
  title: 'Token test raporu',
  sealed: 'c2VhbGVk',
  scriptHashes: [],
  sizeBytes: 500,
  connectionId: null,
  keys: [],
});

async function world(t: Tx, slug = 'org'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const viewer = await t.memberOf(org, `viewer@${slug}.test`, 'viewer');
  return { org, editor, viewer };
}

describe('link plaintext token (0029)', () => {
  it('stores the token and its hash together; share_open still works via the hash', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const reportId = await publishReport(t.rpc, w.org, report());
      const token = newToken();
      const made = await createShareLink(t.rpc, reportId, { token, recipient: 'Ayşe', days: 7 });
      expect(made.id).toMatch(/^[0-9a-f-]{36}$/);

      // Both token and hash are stored.
      await t.admin();
      const row = await t.rows<{ token: string; token_hash: string }>(
        `select token, token_hash from public.share_links where id = $1`,
        [made.id],
      );
      expect(row[0]?.token).toBe(token);
      expect(row[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);

      // The share server can still open it via the hash.
      await t.anon();
      expect(await openShared(t.rpc, token)).not.toBeNull();
    }));

  it('returns the token through console_reports so editors can build a copy link', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const reportId = await publishReport(t.rpc, w.org, report());
      const token = newToken();
      await createShareLink(t.rpc, reportId, { token, recipient: 'Mehmet', days: 14 });

      const [rep] = await listReports(t.rpc, w.org);
      expect(rep?.links[0]?.token).toBe(token);
    }));

  it('a legacy row (token null) is listed with token null and still opens via its hash', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const reportId = await publishReport(t.rpc, w.org, report());
      const token = newToken();
      const hash = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(token, 'utf8'))).toString('hex');
      // Insert a row with only the hash, as old rows look (simulate pre-0029 row).
      await t.admin();
      const [legacyRow] = await t.rows<{ id: string }>(
        `insert into public.share_links (org_id, report_id, token_hash, recipient, expires_at, created_by)
         values ($1, $2, $3, 'Legacy', now() + interval '30 days', null) returning id`,
        [w.org, reportId, hash],
      );

      await t.as(w.editor);
      const [rep] = await listReports(t.rpc, w.org);
      const legacy = rep?.links.find((l) => l.id === legacyRow?.id);
      expect(legacy?.token).toBeNull();

      // share_open still uses the hash and opens the report.
      await t.anon();
      expect(await openShared(t.rpc, token)).not.toBeNull();
    }));

  it('refuses an invalid token shape, bad recipient, or days out of range', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const reportId = await publishReport(t.rpc, w.org, report());
      const good = newToken();
      const code = async (p: Promise<unknown>) =>
        p.then(() => null, (e: unknown) => (e instanceof Error ? (e as { code?: string }).code ?? e.message : String(e)));

      for (const input of [
        { token: 'too-short', recipient: 'Ayşe', days: 30 },
        { token: good, recipient: ' ', days: 30 },
        { token: good, recipient: 'Ayşe', days: 0 },
        { token: good, recipient: 'Ayşe', days: 91 },
      ]) {
        expect(await code(createShareLink(t.rpc, reportId, input))).toBe('invalid');
      }
    }));

  it('refuses a duplicate token (same link door twice)', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const reportId = await publishReport(t.rpc, w.org, report());
      const token = newToken();
      await createShareLink(t.rpc, reportId, { token, recipient: 'Ayşe', days: 30 });
      const code = async (p: Promise<unknown>) =>
        p.then(() => null, (e: unknown) => (e instanceof Error ? (e as { code?: string }).code ?? e.message : String(e)));
      expect(await code(createShareLink(t.rpc, reportId, { token, recipient: 'Mehmet', days: 30 }))).toBe('conflict');
    }));

  it('cross-tenant: another org\'s editor reads no tokens', () =>
    inTx(async (t) => {
      const w = await world(t, 'acme');
      const other = await world(t, 'other');
      await t.as(w.editor);
      const reportId = await publishReport(t.rpc, w.org, report());
      const token = newToken();
      await createShareLink(t.rpc, reportId, { token, recipient: 'Ayşe', days: 7 });

      await t.as(other.editor);
      // Another org sees no rows at all.
      expect(await t.count('public.share_links')).toBe(0);
    }));

  it('a visitor cannot select the token column', () =>
    inTx(async (t) => {
      await t.anon();
      expect(await t.errorOf(`select token from public.share_links`)).toBe(DENIED);
    }));
});
