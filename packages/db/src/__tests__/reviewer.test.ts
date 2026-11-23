import { describe, expect, it } from 'vitest';
import { reviewerWhoami } from '../reviewer';
import { DbError, type RpcClient } from '../rpc';

const USER = '22222222-2222-4222-8222-222222222222';

/** A client that records the call and answers with `data` or with an error of SQLSTATE `code`. */
function client(answer: { data?: unknown; code?: string }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    return answer.code ? { data: null, error: { code: answer.code, message: 'refused' } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

describe('reviewerWhoami', () => {
  it('returns the caller in the names the app uses', async () => {
    const c = client({ data: { user_id: USER, email: 'me@example.com', anonymous: false, member: true } });
    expect(await reviewerWhoami(c)).toEqual({ userId: USER, email: 'me@example.com', anonymous: false, member: true });
    expect(c.calls).toEqual([{ fn: 'reviewer_whoami', args: undefined }]);
  });

  it('is null for a visitor without a session, whichever way the refusal comes', async () => {
    expect(await reviewerWhoami(client({ code: '42501' }))).toBeNull();
    expect(await reviewerWhoami(client({ code: 'PGRST301' }))).toBeNull();
  });

  it('passes on any other failure, and refuses an answer of the wrong shape', async () => {
    await expect(reviewerWhoami(client({ code: '08006' }))).rejects.toBeInstanceOf(DbError);
    await expect(reviewerWhoami(client({ data: { user_id: USER, email: null, anonymous: 'no', member: false } }))).rejects.toMatchObject({ code: 'unexpected' });
    await expect(reviewerWhoami(client({ data: { user_id: USER, email: null, anonymous: false, member: false, extra: 1 } }))).rejects.toMatchObject({ code: 'unexpected' });
  });
});
