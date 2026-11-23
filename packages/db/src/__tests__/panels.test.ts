import { describe, expect, it } from 'vitest';
import { createPanel, createPanelInvite, getPanel, listPanels, removePanelMember, revokePanelInvite } from '../panels';
import type { RpcClient } from '../rpc';

const ORG = '11111111-1111-4111-8111-111111111111';
const PANEL = '33333333-3333-4333-8333-333333333333';
const INVITE = '44444444-4444-4444-8444-444444444444';
const AT = '2026-11-24T10:00:00+00:00';

function client(answer: { data?: unknown; code?: string }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    return answer.code ? { data: null, error: { code: answer.code, message: 'refused' } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

describe('panels', () => {
  it('lists panels with their counts in the names the console uses', async () => {
    const c = client({ data: [{ id: PANEL, slug: 'izmir', name: 'İzmir', join_mode: 'code', created_at: AT, active: 3, requested: 1 }] });
    expect(await listPanels(c, ORG)).toEqual([{ id: PANEL, slug: 'izmir', name: 'İzmir', joinMode: 'code', createdAt: AT, active: 3, requested: 1 }]);
    expect(c.calls).toEqual([{ fn: 'console_panels', args: { p_org: ORG } }]);
  });

  it('reads a panel\'s people by code and refuses a member who comes with anything more', async () => {
    const data = {
      panel: { id: PANEL, org_id: ORG, slug: 'izmir', name: 'İzmir', join_mode: 'request', created_at: AT },
      members: [{ code: 'R-7Q3K', state: 'active', joined_at: AT }],
      invites: [{ id: INVITE, prefix: 'ABCDE', uses: 1, max_uses: null, expires_at: null, revoked_at: null, created_at: AT }],
    };
    const panel = await getPanel(client({ data }), PANEL);
    expect(panel.members).toEqual([{ code: 'R-7Q3K', state: 'active', joinedAt: AT }]);
    expect(panel.invites[0]).toEqual({ id: INVITE, prefix: 'ABCDE', uses: 1, maxUses: null, expiresAt: null, revokedAt: null, createdAt: AT });
    // An address, or a code of another shape, is not something a panel's page may receive.
    await expect(getPanel(client({ data: { ...data, members: [{ code: 'R-7Q3K', state: 'active', joined_at: AT, email: 'x@example.com' }] } }), PANEL)).rejects.toMatchObject({ code: 'unexpected' });
    await expect(getPanel(client({ data: { ...data, members: [{ code: 'ayse@example.com', state: 'active', joined_at: AT }] } }), PANEL)).rejects.toMatchObject({ code: 'unexpected' });
  });

  it('sends each change with the database\'s argument names', async () => {
    const c = client({ data: { id: PANEL, slug: 'izmir' } });
    expect(await createPanel(c, ORG, { name: 'İzmir', joinMode: 'code' })).toEqual({ id: PANEL, slug: 'izmir' });
    const made = client({ data: { id: INVITE, code: 'ABCDE-FGHJK' } });
    expect(await createPanelInvite(made, PANEL, { maxUses: 30, days: 14 })).toEqual({ id: INVITE, code: 'ABCDE-FGHJK' });
    const quiet = client({ data: null });
    await revokePanelInvite(quiet, INVITE);
    await removePanelMember(quiet, PANEL, 'R-7Q3K');
    expect([...c.calls, ...made.calls, ...quiet.calls]).toEqual([
      { fn: 'console_panel_create', args: { p_org: ORG, p_name: 'İzmir', p_join_mode: 'code' } },
      { fn: 'console_panel_invite_create', args: { p_panel: PANEL, p_max_uses: 30, p_days: 14 } },
      { fn: 'console_panel_invite_revoke', args: { p_invite: INVITE } },
      { fn: 'console_panel_member_remove', args: { p_panel: PANEL, p_code: 'R-7Q3K' } },
    ]);
  });

  it('turns refusals into closed codes', async () => {
    await expect(createPanel(client({ code: '42501' }), ORG, { name: 'P', joinMode: 'code' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(removePanelMember(client({ code: 'P0002' }), PANEL, 'R-ZZZZ')).rejects.toMatchObject({ code: 'not_found' });
  });
});
