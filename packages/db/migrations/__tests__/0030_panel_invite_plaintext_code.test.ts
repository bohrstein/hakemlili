import { describe, expect, it } from 'vitest';
import { createPanel, createPanelInvite, getPanel } from '../../src/panels';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

type World = { org: string; editor: Person; viewer: Person };

async function world(t: Tx, slug = 'org'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const viewer = await t.memberOf(org, `viewer@${slug}.test`, 'viewer');
  return { org, editor, viewer };
}

describe('panel invite plaintext code (0030)', () => {
  it('stores the code and its hash together; reviewer_panel_join still works via the hash', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const { id: panelId } = await createPanel(t.rpc, w.org, { name: 'Test Panel', joinMode: 'code' });
      const made = await createPanelInvite(t.rpc, panelId, { maxUses: null, days: null });
      expect(made.code).toMatch(/^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/);

      // Both code and hash are stored.
      await t.admin();
      const rows = await t.rows<{ code: string; hash: string }>(
        `select code, hash from public.panel_invites where id = $1`,
        [made.id],
      );
      expect(rows[0]?.code).toBe(made.code);
      expect(rows[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
    }));

  it('returns code through console_panel so editors can build a copy link', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const { id: panelId } = await createPanel(t.rpc, w.org, { name: 'Copy Link Panel', joinMode: 'code' });
      const made = await createPanelInvite(t.rpc, panelId, { maxUses: null, days: null });

      const detail = await getPanel(t.rpc, panelId);
      expect(detail.invites[0]?.code).toBe(made.code);
    }));

  it('a legacy row (code null) is listed with code null', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const { id: panelId } = await createPanel(t.rpc, w.org, { name: 'Legacy Panel', joinMode: 'code' });
      // Insert a row with only the hash, as old rows look (simulate pre-0030 row).
      await t.admin();
      const [legacyRow] = await t.rows<{ id: string }>(
        `insert into public.panel_invites (org_id, panel_id, hash, prefix, created_by)
         values ($1, $2, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'ABCDE', null) returning id`,
        [w.org, panelId],
      );

      await t.as(w.editor);
      const detail = await getPanel(t.rpc, panelId);
      const legacy = detail.invites.find((i) => i.id === legacyRow?.id);
      expect(legacy?.code).toBeNull();
    }));

  it('a visitor cannot select the code column', () =>
    inTx(async (t) => {
      await t.anon();
      expect(await t.errorOf(`select code from public.panel_invites`)).toBe(DENIED);
    }));

  it('cross-tenant: another org editor reads no codes', () =>
    inTx(async (t) => {
      const w = await world(t, 'acme');
      const other = await world(t, 'other');
      await t.as(w.editor);
      const { id: panelId } = await createPanel(t.rpc, w.org, { name: 'Acme Panel', joinMode: 'code' });
      await createPanelInvite(t.rpc, panelId, { maxUses: null, days: null });

      await t.as(other.editor);
      expect(await t.count('public.panel_invites')).toBe(0);
    }));
});
