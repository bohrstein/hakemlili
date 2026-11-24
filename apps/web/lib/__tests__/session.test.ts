import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewerMe, Whoami } from '@hakemli/db';

// Next's `redirect` and `notFound` end a render by throwing; here they throw something a test can read.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('@/lib/supabase/server', () => ({ serverSupabase: async () => ({}) }));
vi.mock('@/lib/env', () => ({ AUTH_CONFIGURED: true }));

const whoamiMock = vi.fn<() => Promise<Whoami | null>>();
const reviewerMock = vi.fn<() => Promise<ReviewerMe | null>>();
const staffMock = vi.fn<() => Promise<{ staff: boolean }>>();
vi.mock('@hakemli/db', async (original) => ({
  ...(await original<typeof import('@hakemli/db')>()),
  whoami: () => whoamiMock(),
  reviewerWhoami: () => reviewerMock(),
  staffWhoami: () => staffMock(),
}));

const ME: Whoami = {
  userId: '22222222-2222-4222-8222-222222222222',
  email: 'me@example.com',
  orgs: [
    { id: '11111111-1111-4111-8111-111111111111', slug: 'acme', name: 'Acme', role: 'editor' },
    { id: '33333333-3333-4333-8333-333333333333', slug: 'globex', name: 'Globex', role: 'owner' },
  ],
};

async function load() {
  vi.resetModules();
  return import('../session');
}

afterEach(() => vi.clearAllMocks());

describe('requireOrg', () => {
  it('sends a visitor without a session to sign in, and back to the page they asked for', async () => {
    whoamiMock.mockResolvedValue(null);
    const { requireOrg } = await load();
    await expect(requireOrg('acme', { next: '/c/acme/settings/members' })).rejects.toThrow('REDIRECT /login?next=%2Fc%2Facme%2Fsettings%2Fmembers');
    await expect(requireOrg('acme')).rejects.toThrow('REDIRECT /login?next=%2Fc%2Facme');
  });

  it('answers 404 for an organization the person is not in', async () => {
    whoamiMock.mockResolvedValue(ME);
    const { requireOrg } = await load();
    await expect(requireOrg('initech')).rejects.toThrow('NOT_FOUND');
  });

  it('answers 404, not "forbidden", when the role is not enough for the page', async () => {
    whoamiMock.mockResolvedValue(ME);
    const { requireOrg } = await load();
    await expect(requireOrg('acme', { min: 'admin' })).rejects.toThrow('NOT_FOUND');
  });

  it('gives a member the page, with their role in that organization', async () => {
    whoamiMock.mockResolvedValue(ME);
    const { requireOrg } = await load();
    expect((await requireOrg('acme')).org.role).toBe('editor');
    expect((await requireOrg('globex', { min: 'admin' })).org.role).toBe('owner');
  });

  it('treats an expired session as no session', async () => {
    const { DbError } = await import('@hakemli/db');
    whoamiMock.mockRejectedValue(new DbError('signed_out'));
    const { requireOrg } = await load();
    await expect(requireOrg('acme')).rejects.toThrow(/^REDIRECT \/login/);
  });

  it('does not hide a database that is down behind a sign-in page', async () => {
    const { DbError } = await import('@hakemli/db');
    whoamiMock.mockRejectedValue(new DbError('unavailable'));
    const { requireOrg } = await load();
    await expect(requireOrg('acme')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('requireUser', () => {
  it('returns the person, or sends them to sign in', async () => {
    const { requireUser } = await load();
    whoamiMock.mockResolvedValue(ME);
    expect((await requireUser()).email).toBe('me@example.com');
    whoamiMock.mockResolvedValue(null);
    await expect(requireUser()).rejects.toThrow('REDIRECT /login');
  });
});

describe('requireReviewer', () => {
  const REVIEWER: ReviewerMe = { userId: '44444444-4444-4444-8444-444444444444', email: 'me@example.com', anonymous: false, member: false, ready: false };

  it('sends a visitor without a session to the reviewer door, and back to the page they asked for', async () => {
    reviewerMock.mockResolvedValue(null);
    const { requireReviewer } = await load();
    await expect(requireReviewer('/r/kazanc')).rejects.toThrow('REDIRECT /r/giris?next=%2Fr%2Fkazanc');
    await expect(requireReviewer()).rejects.toThrow('REDIRECT /r/giris');
  });

  it('sends an anonymous session of a public test to the door too: it has no account to show', async () => {
    reviewerMock.mockResolvedValue({ ...REVIEWER, email: null, anonymous: true });
    const { requireReviewer } = await load();
    await expect(requireReviewer('/r')).rejects.toThrow('REDIRECT /r/giris?next=%2Fr');
  });

  it('gives a person with an account the page, member of an organization or not', async () => {
    reviewerMock.mockResolvedValue(REVIEWER);
    const { requireReviewer } = await load();
    expect(await requireReviewer('/r')).toEqual(REVIEWER);
    reviewerMock.mockResolvedValue({ ...REVIEWER, member: true });
    expect((await (await load()).requireReviewer('/r')).member).toBe(true);
  });
});

describe('requireStaff', () => {
  it('sends a visitor without a session to sign in, and asks nothing else', async () => {
    whoamiMock.mockResolvedValue(null);
    const { requireStaff } = await load();
    await expect(requireStaff('/ops/kalite')).rejects.toThrow('REDIRECT /login?next=%2Fops%2Fkalite');
    expect(staffMock).not.toHaveBeenCalled();
  });

  it('answers 404 to anyone signed in who is not one of our staff, owner of an organization or not', async () => {
    whoamiMock.mockResolvedValue(ME);
    staffMock.mockResolvedValue({ staff: false });
    const { requireStaff } = await load();
    await expect(requireStaff('/ops')).rejects.toThrow('NOT_FOUND');
  });

  it('gives one of our staff the page', async () => {
    whoamiMock.mockResolvedValue(ME);
    staffMock.mockResolvedValue({ staff: true });
    const { requireStaff } = await load();
    expect(await requireStaff('/ops')).toEqual(ME);
  });
});
