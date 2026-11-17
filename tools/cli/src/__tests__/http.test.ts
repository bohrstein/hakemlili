import { DbError, call, listDatasets } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { FIRST_WAIT_MS, RETRIES, apiClient, type Fetch } from '../http';

const KEY = `hk_${'ab12'.repeat(16)}`;
const BASE = 'https://hakemli.example/api/v1';
const ORG = '7f3c2a10-0000-4000-8000-000000000001';

type Reply = { status: number; body: unknown } | 'throw' | 'not json';

function server(...replies: Reply[]) {
  const requests: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  const fetch: Fetch = vi.fn(async (url, init) => {
    requests.push({ url, ...init });
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply === 'throw' || reply === undefined) throw new Error('connect ECONNREFUSED');
    if (reply === 'not json') return { status: 502, json: async () => JSON.parse('<html>') as unknown };
    return { status: reply.status, json: async () => reply.body };
  });
  const waits: number[] = [];
  const client = apiClient({ base: BASE, key: KEY, fetch, wait: async (ms) => void waits.push(ms) });
  return { client, requests, waits };
}

describe('apiClient', () => {
  it('posts a call to its function with the key in the header and the arguments as the body', async () => {
    const { client, requests } = server({ status: 200, body: { data: [{ id: 'd' }] } });
    expect(await client.rpc('console_datasets', { p_org: ORG })).toEqual({ data: [{ id: 'd' }], error: null });
    expect(requests).toEqual([{ url: `${BASE}/rpc/console_datasets`, method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ p_org: ORG }) }]);
    await client.rpc('console_study_set_status');
    expect(requests[1]?.body).toBe('{}');
  });

  it('gives a refusal the state the typed wrappers read, so they raise what the console raises', async () => {
    for (const [body, code] of [
      [{ error: 'invalid', state: '23514' }, 'invalid'],
      [{ error: 'forbidden', state: '42501' }, 'forbidden'],
      [{ error: 'in_use', state: '55006' }, 'in_use'],
      [{ error: 'signed_out', state: '28000' }, 'signed_out'],
      [{ error: 'over_budget', state: 'HK429' }, 'over_budget'],
      // An answer that names no state: its word stands for one.
      [{ error: 'signed_out' }, 'signed_out'],
      [{ error: 'forbidden' }, 'forbidden'],
      [{ error: 'invalid' }, 'invalid'],
      [{ error: 'not_found' }, 'not_found'],
      [{ error: 'conflict' }, 'conflict'],
      [{ error: 'in_use' }, 'in_use'],
      [{ error: 'over_budget' }, 'over_budget'],
      [{ error: 'unavailable' }, 'unavailable'],
      [{ error: 'too_large' }, 'unavailable'],
    ] as const) {
      const { client } = server({ status: 400, body });
      const refused = await call(client, 'console_datasets', { p_org: ORG }).catch((error: unknown) => error);
      expect(refused, JSON.stringify(body)).toBeInstanceOf(DbError);
      expect((refused as DbError).code, JSON.stringify(body)).toBe(code);
    }
  });

  it('reads a refusal as a refusal, never as an empty answer', async () => {
    const { client } = server({ status: 409, body: { error: 'in_use', state: '55006' } });
    expect(await client.rpc('console_study_publish', {})).toEqual({ data: null, error: { code: '55006' } });
  });

  it('turns no answer, or one it cannot read, into unavailable', async () => {
    // An answer in the right shape under an error status is not taken for one either.
    for (const reply of ['throw', 'not json', { status: 200, body: { rows: [] } }, { status: 200, body: [{ data: [] }] }, { status: 500, body: null }, { status: 502, body: { data: [] } }] as const) {
      const { client } = server(reply);
      await expect(listDatasets(client, ORG)).rejects.toMatchObject({ code: 'unavailable' });
    }
  });

  it('waits and tries again while the server says too often, a few times, then gives up', async () => {
    const tooOften = { status: 429, body: { error: 'too_often' } };
    const { client, requests, waits } = server(tooOften, tooOften, { status: 200, body: { data: [] } });
    expect(await client.rpc('console_datasets', { p_org: ORG })).toEqual({ data: [], error: null });
    expect(requests).toHaveLength(3);
    expect(waits).toEqual([FIRST_WAIT_MS, FIRST_WAIT_MS * 2]);

    const always = server(tooOften);
    expect((await always.client.rpc('console_datasets', {})).error).toEqual({ code: 'too_often' });
    expect(always.requests).toHaveLength(RETRIES + 1);
    expect(always.waits).toEqual([1, 2, 4, 8].map((factor) => FIRST_WAIT_MS * factor));

    // A spent day is not waited out.
    const spent = server({ status: 429, body: { error: 'over_budget', state: 'HK429' } });
    expect((await spent.client.rpc('console_datasets', {})).error).toEqual({ code: 'HK429' });
    expect(spent.requests).toHaveLength(1);
  });

  it('names the function safely in the address', async () => {
    const { client, requests } = server({ status: 400, body: { error: 'invalid' } });
    await client.rpc('console datasets/../x', {});
    expect(requests[0]?.url).toBe(`${BASE}/rpc/console%20datasets%2F..%2Fx`);
  });
});

describe('apiClient.whoami', () => {
  const identity = { org: ORG, slug: 'acme', role: 'editor', name: 'CI', dailyLimit: 1000, usedToday: 3, functions: ['console_datasets'] };

  it('asks with a GET and gives the key\'s identity', async () => {
    const { client, requests } = server({ status: 200, body: { data: identity } });
    expect(await client.whoami()).toEqual(identity);
    expect(requests[0]).toMatchObject({ url: `${BASE}/whoami`, method: 'GET', headers: { authorization: `Bearer ${KEY}` } });
    expect(requests[0]?.body).toBeUndefined();
  });

  it('raises the refusal, or unavailable', async () => {
    for (const [reply, code] of [
      [{ status: 401, body: { error: 'signed_out' } }, 'signed_out'],
      [{ status: 429, body: { error: 'over_budget' } }, 'over_budget'],
      [{ status: 403, body: { error: 'forbidden' } }, 'forbidden'],
      [{ status: 502, body: { error: 'unexpected' } }, 'unavailable'],
      [{ status: 200, body: { data: { org: 'x' } } }, 'unexpected'],
      [{ status: 502, body: { data: identity } }, 'unavailable'],
      [{ status: 503, body: null }, 'unavailable'],
      ['throw', 'unavailable'],
    ] as const) {
      const { client } = server(reply);
      await expect(client.whoami(), JSON.stringify(reply)).rejects.toMatchObject({ code });
    }
  });
});
