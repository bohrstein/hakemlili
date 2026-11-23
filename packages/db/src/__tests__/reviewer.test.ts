import { describe, expect, it } from 'vitest';
import { acceptConsent, joinPanel, myPanels, requestDeletion, reviewerEarnings, reviewerProfile, reviewerTasks, reviewerWhoami, saveProfile, withdrawConsent } from '../reviewer';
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
    const c = client({ data: { user_id: USER, email: 'me@example.com', anonymous: false, member: true, ready: true } });
    expect(await reviewerWhoami(c)).toEqual({ userId: USER, email: 'me@example.com', anonymous: false, member: true, ready: true });
    expect(c.calls).toEqual([{ fn: 'reviewer_whoami', args: undefined }]);
  });

  it('is null for a visitor without a session, whichever way the refusal comes', async () => {
    expect(await reviewerWhoami(client({ code: '42501' }))).toBeNull();
    expect(await reviewerWhoami(client({ code: 'PGRST301' }))).toBeNull();
  });

  it('passes on any other failure, and refuses an answer of the wrong shape', async () => {
    await expect(reviewerWhoami(client({ code: '08006' }))).rejects.toBeInstanceOf(DbError);
    await expect(reviewerWhoami(client({ data: { user_id: USER, email: null, anonymous: 'no', member: false, ready: false } }))).rejects.toMatchObject({ code: 'unexpected' });
    await expect(reviewerWhoami(client({ data: { user_id: USER, email: null, anonymous: false, member: false, ready: false, extra: 1 } }))).rejects.toMatchObject({ code: 'unexpected' });
  });
});

const PROFILE_ROW = { birth_year: 1990, gender: 'female', city: '35', education: 'bachelor', occupation: 'design', updated_at: '2026-11-24T10:00:00+00:00' };
const CURRENT = { terms: 'draft-1', privacy: 'draft-1', demographics: 'draft-1' };

describe('reviewerProfile', () => {
  it('returns the profile, the acceptances and the current texts in the names the app uses', async () => {
    const c = client({
      data: {
        profile: PROFILE_ROW,
        consents: [{ kind: 'terms', version: 'draft-1', accepted_at: '2026-11-24T10:00:00+00:00', withdrawn_at: null }],
        current: CURRENT,
        delete_requested: false,
        ready: false,
      },
    });
    expect(await reviewerProfile(c)).toEqual({
      profile: { birthYear: 1990, gender: 'female', city: '35', education: 'bachelor', occupation: 'design', updatedAt: '2026-11-24T10:00:00+00:00' },
      consents: [{ kind: 'terms', version: 'draft-1', acceptedAt: '2026-11-24T10:00:00+00:00', withdrawnAt: null }],
      current: CURRENT,
      deleteRequested: false,
      ready: false,
    });
    expect(c.calls).toEqual([{ fn: 'reviewer_profile', args: undefined }]);
  });

  it('has no profile until one is given, and refuses an unknown code or text', async () => {
    expect((await reviewerProfile(client({ data: { profile: null, consents: [], current: CURRENT, delete_requested: false, ready: false } }))).profile).toBeNull();
    await expect(reviewerProfile(client({ data: { profile: { ...PROFILE_ROW, gender: 'x' }, consents: [], current: CURRENT, delete_requested: false, ready: false } }))).rejects.toMatchObject({ code: 'unexpected' });
    await expect(reviewerProfile(client({ data: { profile: null, consents: [{ kind: 'marketing', version: 'v', accepted_at: '2026-11-24T10:00:00+00:00', withdrawn_at: null }], current: CURRENT, delete_requested: false, ready: false } }))).rejects.toMatchObject({ code: 'unexpected' });
  });

  it('is refused to an anonymous session', async () => {
    await expect(reviewerProfile(client({ code: '42501' }))).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('writing a profile and the texts', () => {
  it('sends each call with the database\'s argument names', async () => {
    const c = client({ data: null });
    await saveProfile(c, { birthYear: 1990, gender: 'male', city: '06', education: 'master', occupation: 'technology' });
    await acceptConsent(c, 'privacy', 'draft-1');
    await withdrawConsent(c, 'demographics');
    await requestDeletion(c);
    expect(c.calls).toEqual([
      { fn: 'reviewer_profile_save', args: { p_birth_year: 1990, p_gender: 'male', p_city: '06', p_education: 'master', p_occupation: 'technology' } },
      { fn: 'reviewer_consent_accept', args: { p_kind: 'privacy', p_version: 'draft-1' } },
      { fn: 'reviewer_consent_withdraw', args: { p_kind: 'demographics' } },
      { fn: 'reviewer_request_delete', args: undefined },
    ]);
  });

  it('turns the database\'s refusals into closed codes', async () => {
    await expect(saveProfile(client({ code: '42501' }), { birthYear: 1990, gender: 'male', city: '06', education: 'master', occupation: 'technology' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(acceptConsent(client({ code: '22023' }), 'terms', 'draft-0')).rejects.toMatchObject({ code: 'invalid' });
  });
});

const STUDY = '55555555-5555-4555-8555-555555555555';

describe('panels and tasks', () => {
  it('joins with a code and lists the caller\'s panels', async () => {
    const c = client({ data: { panel: 'İzmir', org: 'Acme', code: 'R-7Q3K', state: 'active' } });
    expect(await joinPanel(c, 'abcde-fghjk')).toEqual({ panel: 'İzmir', org: 'Acme', code: 'R-7Q3K', state: 'active' });
    expect(c.calls).toEqual([{ fn: 'reviewer_panel_join', args: { p_code: 'abcde-fghjk' } }]);
    await expect(joinPanel(client({ code: 'P0002' }), 'nope')).rejects.toMatchObject({ code: 'not_found' });
    const mine = client({ data: [{ panel: 'İzmir', org: 'Acme', code: 'R-7Q3K', state: 'requested', joined_at: '2026-11-24T10:00:00+00:00' }] });
    expect(await myPanels(mine)).toEqual([{ panel: 'İzmir', org: 'Acme', code: 'R-7Q3K', state: 'requested', joinedAt: '2026-11-24T10:00:00+00:00' }]);
  });

  it('lists the tasks left, with the estimate when the study froze one', async () => {
    const row = { study: STUDY, name: 'Görseller', org: 'Acme', panel: 'İzmir', done: 1, left: 3, seconds_per_task: null, reward_minor: null, currency: null };
    expect(await reviewerTasks(client({ data: [row] }))).toEqual([{ study: STUDY, name: 'Görseller', org: 'Acme', panel: 'İzmir', done: 1, left: 3, secondsPerTask: null, rewardMinor: null, currency: null }]);
    const paid = (await reviewerTasks(client({ data: [{ ...row, seconds_per_task: '30', reward_minor: '150', currency: 'TRY' }] })))[0];
    expect(paid).toMatchObject({ secondsPerTask: 30, rewardMinor: 150, currency: 'TRY' });
    await expect(reviewerTasks(client({ data: [{ ...row, seconds_per_task: 'soon' }] }))).rejects.toMatchObject({ code: 'unexpected' });
  });
});

describe('reviewerEarnings', () => {
  it('returns the totals in minor units and a line per study', async () => {
    const c = client({
      data: {
        currency: 'TRY',
        pending: 300,
        payable: 150,
        paid: 0,
        next_payable_at: '2026-12-01T10:00:00+00:00',
        studies: [{ study: STUDY, name: 'Görseller', org: 'Acme', answers: 3, pending: 300, payable: 150, paid: 0, void: 0, last_at: '2026-11-24T10:00:00+00:00' }],
      },
    });
    expect(await reviewerEarnings(c)).toEqual({
      currency: 'TRY',
      pending: 300,
      payable: 150,
      paid: 0,
      nextPayableAt: '2026-12-01T10:00:00+00:00',
      studies: [{ study: STUDY, name: 'Görseller', org: 'Acme', answers: 3, pending: 300, payable: 150, paid: 0, void: 0, lastAt: '2026-11-24T10:00:00+00:00' }],
    });
    expect(c.calls).toEqual([{ fn: 'reviewer_earnings', args: undefined }]);
  });

  it('refuses an amount that is not a whole number of minor units', async () => {
    await expect(reviewerEarnings(client({ data: { currency: 'TRY', pending: 1.5, payable: 0, paid: 0, next_payable_at: null, studies: [] } }))).rejects.toMatchObject({ code: 'unexpected' });
  });
});
