import { describe, expect, it } from 'vitest';
import { createStudyLink, listStudyLinks, openLink, peekLink, revokeStudyLink, setLinkTraits } from '../links';
import type { RpcClient } from '../rpc';

const STUDY = '55555555-5555-4555-8555-555555555555';
const LINK = '66666666-6666-4666-8666-666666666666';
const TOKEN = 'abcdefghjkmnpqrstuvwxyz234567892';

function client(answer: { data?: unknown; code?: string }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    return answer.code ? { data: null, error: { code: answer.code, message: 'refused' } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

describe('public links', () => {
  it('peek at what a token opens, and at nothing for a token that opens nothing', async () => {
    const c = client({ data: { study: STUDY, name: 'Açık test', org: 'Acme', tasks: 12, seconds_per_task: '15', cap: null } });
    expect(await peekLink(c, TOKEN)).toEqual({ study: STUDY, name: 'Açık test', org: 'Acme', tasks: 12, secondsPerTask: 15, cap: null });
    expect(c.calls).toEqual([{ fn: 'desk_link_peek', args: { p_token: TOKEN } }]);
    expect(await peekLink(client({ data: null }), 'nope')).toBeNull();
  });

  it('open a token and say traits, with the database\'s argument names', async () => {
    const c = client({ data: { study: STUDY, anonymous: true, traits: false } });
    expect(await openLink(c, TOKEN)).toEqual({ study: STUDY, anonymous: true, traits: false });
    const q = client({ data: null });
    await setLinkTraits(q, STUDY, { age: '25-34', gender: null });
    expect([...c.calls, ...q.calls]).toEqual([
      { fn: 'desk_link_open', args: { p_token: TOKEN } },
      { fn: 'desk_link_traits', args: { p_study: STUDY, p_age: '25-34', p_gender: null } },
    ]);
    await expect(openLink(client({ code: 'P0002' }), TOKEN)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('make, list and revoke a study\'s tokens; a listed link never carries its token', async () => {
    expect(await createStudyLink(client({ data: { id: LINK, token: TOKEN } }), STUDY, 3)).toEqual({ id: LINK, token: TOKEN });
    const listed = client({ data: [{ id: LINK, prefix: 'abcdef', cap: 3, revoked_at: null, created_at: '2026-11-24T10:00:00+00:00', visitors: 2 }] });
    expect(await listStudyLinks(listed, STUDY)).toEqual([{ id: LINK, prefix: 'abcdef', cap: 3, revokedAt: null, createdAt: '2026-11-24T10:00:00+00:00', visitors: 2 }]);
    await expect(listStudyLinks(client({ data: [{ id: LINK, prefix: 'abcdef', cap: 3, revoked_at: null, created_at: '2026-11-24T10:00:00+00:00', visitors: 2, token: TOKEN }] }), STUDY)).rejects.toMatchObject({ code: 'unexpected' });
    const quiet = client({ data: null });
    await revokeStudyLink(quiet, LINK);
    expect(quiet.calls).toEqual([{ fn: 'console_study_link_revoke', args: { p_link: LINK } }]);
  });
});
