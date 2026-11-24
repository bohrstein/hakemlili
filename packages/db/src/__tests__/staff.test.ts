import { describe, expect, it } from 'vitest';
import type { RpcClient } from '../rpc';
import { decideFlag, decidePanelRequest, panelRequests, qualityQueue, staffWhoami } from '../staff';

const FLAG = '55555555-5555-4555-8555-555555555555';
const PANEL = '33333333-3333-4333-8333-333333333333';
const AT = '2026-11-24T10:00:00+00:00';

function client(answer: { data?: unknown; code?: string }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    return answer.code ? { data: null, error: { code: answer.code, message: 'refused' } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

describe('staff', () => {
  it('reads the quality queue in the names /ops uses', async () => {
    const row = { id: FLAG, kind: 'too_fast', detail: { duration_ms: 400, floor_ms: 1250 }, created_at: AT, study: 'Görseller', org: 'acme', reviewer: 'ayse@example.com', duration_ms: 400, earning_minor: 25 };
    const c = client({ data: [row] });
    expect(await qualityQueue(c)).toEqual([
      { id: FLAG, kind: 'too_fast', detail: { duration_ms: 400, floor_ms: 1250 }, createdAt: AT, study: 'Görseller', org: 'acme', reviewer: 'ayse@example.com', durationMs: 400, earningMinor: 25 },
    ]);
    expect(c.calls).toEqual([{ fn: 'staff_quality_queue', args: {} }]);
    await expect(qualityQueue(client({ data: [{ ...row, kind: 'disagrees' }] }))).rejects.toMatchObject({ code: 'unexpected' });
  });

  it('reads the panel requests, and refuses a member code of another shape', async () => {
    const row = { panel: PANEL, panel_name: 'İzmir', org: 'acme', code: 'R-7Q3K', joined_at: AT, reviewer: 'ayse@example.com', ready: true, age: '35-44', gender: 'female', city: '35' };
    expect(await panelRequests(client({ data: [row] }))).toEqual([
      { panelId: PANEL, panelName: 'İzmir', org: 'acme', code: 'R-7Q3K', joinedAt: AT, reviewer: 'ayse@example.com', ready: true, age: '35-44', gender: 'female', city: '35' },
    ]);
    await expect(panelRequests(client({ data: [{ ...row, code: 'ayse' }] }))).rejects.toMatchObject({ code: 'unexpected' });
  });

  it('sends each decision with the database\'s argument names, and maps a refusal', async () => {
    const c = client({ data: null });
    await decideFlag(c, FLAG, 'confirmed');
    await decidePanelRequest(c, PANEL, 'R-7Q3K', 'reject');
    expect(c.calls).toEqual([
      { fn: 'staff_quality_decide', args: { p_event: FLAG, p_decision: 'confirmed' } },
      { fn: 'staff_panel_decide', args: { p_panel: PANEL, p_code: 'R-7Q3K', p_decision: 'reject' } },
    ]);
    expect(await staffWhoami(client({ data: { staff: false } }))).toEqual({ staff: false });
    await expect(qualityQueue(client({ code: '42501' }))).rejects.toMatchObject({ code: 'forbidden' });
    await expect(decideFlag(client({ code: 'P0002' }), FLAG, 'dismissed')).rejects.toMatchObject({ code: 'not_found' });
  });
});
