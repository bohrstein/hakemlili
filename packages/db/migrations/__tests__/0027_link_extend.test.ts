import { describe, expect, it } from 'vitest';
import { hashToken, newToken } from '@hakemli/core/node';
import { createShareLink, extendShareLink, publishReport, revokeShareLink, type ReportInput } from '../../src/reports';
import { DbError } from '../../src/rpc';
import { inTx, type Person, type Tx } from '../../test/helpers';

type World = { org: string; owner: Person; editor: Person; viewer: Person };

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
  return { org, owner, editor, viewer };
}

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof DbError ? error.code : String(error)),
  );

/** A fresh report with one live link; the caller is left as the editor. */
async function newLink(t: Tx, w: World, days = 30) {
  await t.as(w.editor);
  const id = await publishReport(t.rpc, w.org, report());
  const token = newToken();
  const link = await createShareLink(t.rpc, id, { tokenHash: hashToken(token), recipient: 'Ayşe', days });
  return { reportId: id, linkId: link.id, token, expiresAt: link.expiresAt };
}

describe('link extend (0027)', () => {
  it('moves a live link\'s expiry to now + days, in editor hands', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { linkId } = await newLink(t, w, 5);
      const returned = await extendShareLink(t.rpc, linkId, 30);
      const stored = await t.value<string>(`select expires_at::text from public.share_links where id = $1`, [linkId]);
      // The returned expiry matches the stored one.
      expect(new Date(returned).getTime()).toBe(new Date(stored).getTime());
      // About 30 days ahead of now (a day of slack for the scratch cluster's clock).
      const days = (new Date(returned).getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(29);
      expect(days).toBeLessThan(31);
    }));

  it('brings an expired link back to life', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { linkId } = await newLink(t, w);
      // Backdate the link under the service role: no human can write here.
      await t.admin();
      await t.rows(`update public.share_links set expires_at = now() - interval '2 days' where id = $1`, [linkId]);
      await t.as(w.editor);
      await extendShareLink(t.rpc, linkId, 7);
      expect(await t.value<boolean>(`select expires_at > now() from public.share_links where id = $1`, [linkId])).toBe(true);
    }));

  it('refuses a viewer', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { linkId } = await newLink(t, w);
      await t.as(w.viewer);
      expect(await code(extendShareLink(t.rpc, linkId, 30))).toBe('forbidden');
    }));

  it('refuses a revoked link, and another organization\'s editor cannot see it either', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { linkId } = await newLink(t, w);
      await revokeShareLink(t.rpc, linkId);
      expect(await code(extendShareLink(t.rpc, linkId, 30))).toBe('not_found');
      const other = await world(t, 'other');
      await t.as(other.editor);
      expect(await code(extendShareLink(t.rpc, linkId, 30))).toBe('not_found');
    }));

  it('refuses a bogus link id', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      expect(await code(extendShareLink(t.rpc, '00000000-0000-4000-8000-000000000000', 30))).toBe('not_found');
    }));

  it('refuses a day count outside 1 to 90', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { linkId } = await newLink(t, w);
      await t.as(w.editor);
      for (const days of [0, -1, 91, 365]) {
        expect(await code(extendShareLink(t.rpc, linkId, days))).toBe('invalid');
      }
      // The 90-day ceiling is accepted.
      await extendShareLink(t.rpc, linkId, 90);
    }));

  it('leaves opens, created_at and revoked_at alone, and writes one audit row per call', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { linkId } = await newLink(t, w);
      const before = await t.rows<{ created_at: string; opens: number; revoked_at: string | null }>(
        `select created_at::text, opens, revoked_at::text from public.share_links where id = $1`,
        [linkId],
      );
      await t.as(w.editor);
      await extendShareLink(t.rpc, linkId, 10);
      await extendShareLink(t.rpc, linkId, 60);
      const after = await t.rows<{ created_at: string; opens: number; revoked_at: string | null }>(
        `select created_at::text, opens, revoked_at::text from public.share_links where id = $1`,
        [linkId],
      );
      expect(after).toEqual(before);
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'link.extended' and target = $1`, [linkId])).toBe(2);
      const detail = await t.value<{ days: number; new_expires_at: string }>(
        `select detail from public.audit_log where action = 'link.extended' and target = $1 order by at desc limit 1`,
        [linkId],
      );
      expect(detail.days).toBe(60);
      expect(typeof detail.new_expires_at).toBe('string');
    }));
});
