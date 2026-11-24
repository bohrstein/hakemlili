import { describe, expect, it } from 'vitest';
import type { RpcClient } from '../rpc';
import { studySpend } from '../studies';

const STUDY = '55555555-5555-4555-8555-555555555555';

function client(answer: { data?: unknown; code?: string }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    return answer.code ? { data: null, error: { code: answer.code, message: 'refused' } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

describe('studySpend', () => {
  it('reads what a paying study spent, in the names the console uses', async () => {
    const c = client({ data: { reward_minor: 25, currency: 'TRY', answers: 2, spent_minor: 50, planned_minor: 300 } });
    expect(await studySpend(c, STUDY)).toEqual({ rewardMinor: 25, currency: 'TRY', answers: 2, spentMinor: 50, plannedMinor: 300 });
    expect(c.calls).toEqual([{ fn: 'console_study_spend', args: { p_study: STUDY } }]);
  });

  it('reads nothing to pay for a study that pays nothing, and refuses a figure with a reviewer in it', async () => {
    expect(await studySpend(client({ data: { reward_minor: null, currency: null, answers: 0, spent_minor: 0, planned_minor: null } }), STUDY)).toEqual({ rewardMinor: null, currency: null, answers: 0, spentMinor: 0, plannedMinor: null });
    await expect(studySpend(client({ data: { reward_minor: 25, currency: 'TRY', answers: 1, spent_minor: 25, planned_minor: 50, reviewer: 'x' } }), STUDY)).rejects.toMatchObject({ code: 'unexpected' });
    await expect(studySpend(client({ code: '42501' }), STUDY)).rejects.toMatchObject({ code: 'forbidden' });
  });
});
