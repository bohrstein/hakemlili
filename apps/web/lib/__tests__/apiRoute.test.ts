import { createRateLimiter } from '@hakemli/core';
import type { RpcClient } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { MAX_BODY_BYTES, apiCall, apiWhoami, keyOf, readBody, type ApiDeps } from '../apiRoute';

const KEY = `hk_${'1a2b3c4d'.repeat(8)}`;
const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const signedIn = { authorization: `Bearer ${KEY}`, caller: '203.0.113.7' };

type Answer = { data: unknown; error: { code?: string; message?: string } | null };

function deps(answers: Record<string, Answer | (() => never)> = {}, overrides: Partial<ApiDeps> = {}) {
  const lines: { event: string; fields: Record<string, unknown> }[] = [];
  const rpc = vi.fn(async (fn: string): Promise<Answer> => {
    const answer = answers[fn] ?? { data: null, error: null };
    return typeof answer === 'function' ? answer() : answer;
  });
  const value: ApiDeps = {
    client: { rpc } as RpcClient,
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => 0,
    log: (event, fields) => lines.push({ event, fields }),
    ...overrides,
  };
  return { deps: value, rpc, lines };
}

describe('keyOf', () => {
  it('reads a bearer key and nothing else', () => {
    expect(keyOf(`Bearer ${KEY}`)).toBe(KEY);
    for (const header of [null, '', KEY, `bearer ${KEY}`, `Bearer ${KEY} `, `Bearer ${KEY.toUpperCase()}`, `Bearer ${KEY.slice(0, -1)}`, `Bearer ${KEY}0`, `Basic ${KEY}`]) expect(keyOf(header)).toBeNull();
  });
});

describe('apiCall', () => {
  it('runs the function through the key, with the body as its arguments', async () => {
    const { deps: d, rpc, lines } = deps({ api_call: { data: [{ id: 'd-1', slug: 'videos' }], error: null } });
    const response = await apiCall('console_datasets', { p_org: ORG }, signedIn, d);
    expect(lines).toEqual([{ event: 'api.call', fields: { key: 'hk_1a2b3c4d', fn: 'console_datasets', outcome: 'ok' } }]);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ data: [{ id: 'd-1', slug: 'videos' }] });
    expect(rpc).toHaveBeenCalledWith('api_call', { p_key: KEY, p_function: 'console_datasets', p_args: { p_org: ORG } });
  });

  it('sends no arguments as an empty object, and a function with no answer as null data', async () => {
    const { deps: d, rpc } = deps();
    const response = await apiCall('console_study_set_status', undefined, signedIn, d);
    expect(await response.json()).toEqual({ data: null });
    expect(rpc).toHaveBeenCalledWith('api_call', { p_key: KEY, p_function: 'console_study_set_status', p_args: {} });
    expect(await (await apiCall('console_study_set_status', null, signedIn, d)).json()).toEqual({ data: null });
    expect(rpc).toHaveBeenLastCalledWith('api_call', { p_key: KEY, p_function: 'console_study_set_status', p_args: {} });
    // A client that leaves the data out still answers with the key, so a caller can tell success by its shape.
    const { deps: bare } = deps({ api_call: { data: undefined, error: null } });
    expect(await (await apiCall('console_study_set_status', {}, signedIn, bare)).json()).toEqual({ data: null });
  });

  it('refuses a missing or malformed key before asking the database', async () => {
    for (const authorization of [null, `Bearer ${KEY.slice(0, 20)}`, 'Bearer hk_live']) {
      const { deps: d, rpc } = deps();
      const response = await apiCall('console_datasets', {}, { authorization, caller: '203.0.113.7' }, d);
      expect(response.status).toBe(401);
      expect(response.headers.get('www-authenticate')).toBe('Bearer');
      expect(await response.json()).toEqual({ error: 'signed_out' });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('refuses a function name or arguments of the wrong shape before asking the database', async () => {
    for (const [fn, body] of [
      ['Console_datasets', {}],
      ['console-datasets', {}],
      ['console_datasets;drop', {}],
      ['', {}],
      ['console_datasets', [ORG]],
      ['console_datasets', 'p_org'],
      ['console_datasets', 3],
    ] as const) {
      const { deps: d, rpc } = deps();
      const response = await apiCall(fn, body, signedIn, d);
      expect(response.status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('maps each refusal to its status, passing through only the states the command line reads', async () => {
    const cases: [string, number, string, string | undefined][] = [
      ['42501', 403, 'forbidden', '42501'],
      ['22023', 400, 'invalid', '22023'],
      ['23514', 400, 'invalid', '23514'],
      ['28000', 401, 'signed_out', '28000'],
      ['HK429', 429, 'over_budget', 'HK429'],
      ['P0002', 404, 'not_found', 'P0002'],
      ['23505', 409, 'conflict', '23505'],
      ['55006', 409, 'in_use', '55006'],
      ['XX000', 503, 'unavailable', undefined],
      ['42883', 503, 'unavailable', undefined],
    ];
    for (const [state, status, error, passed] of cases) {
      const { deps: d, lines } = deps({ api_call: { data: null, error: { code: state, message: 'internal detail with a value' } } });
      const response = await apiCall('console_datasets', {}, signedIn, d);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual(passed === undefined ? { error } : { error, state: passed });
      // The log keeps closed codes: a state no wrapper reads is "other", and the database's message never.
      expect(lines[0]?.fields.state).toBe(passed ?? 'other');
      expect(JSON.stringify(lines)).not.toContain('internal detail');
    }
  });

  it('answers 503 when the database cannot be reached', async () => {
    const { deps: d, lines } = deps({
      api_call: () => {
        throw new Error('fetch failed');
      },
    });
    const response = await apiCall('console_datasets', {}, signedIn, d);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'unavailable' });
    expect(lines).toEqual([{ event: 'api.call', fields: { key: 'hk_1a2b3c4d', fn: 'console_datasets', outcome: 'unavailable' } }]);
  });

  it('spends a budget per calling address before anything else', async () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const { deps: d, rpc } = deps({}, { limiter });
    expect((await apiCall('console_datasets', {}, signedIn, d)).status).toBe(200);
    expect((await apiCall('console_datasets', {}, { authorization: null, caller: '203.0.113.7' }, d)).status).toBe(401);
    const third = await apiCall('console_datasets', {}, signedIn, d);
    expect(third.status).toBe(429);
    expect(await third.json()).toEqual({ error: 'too_often' });
    // Another address has its own budget.
    expect((await apiCall('console_datasets', {}, { ...signedIn, caller: '198.51.100.2' }, d)).status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('logs the key prefix, the function and the outcome, never the key or an argument', async () => {
    const { deps: d, lines } = deps({ api_call: { data: null, error: { code: '42501' } } });
    await apiCall('console_dataset_create', { p_org: ORG, p_name: 'gizli ad' }, signedIn, d);
    expect(lines).toEqual([{ event: 'api.call', fields: { key: 'hk_1a2b3c4d', fn: 'console_dataset_create', outcome: 'forbidden', state: '42501' } }]);
    expect(JSON.stringify(lines)).not.toContain(KEY);
    expect(JSON.stringify(lines)).not.toContain('gizli ad');
    expect(JSON.stringify(lines)).not.toContain(ORG);
  });
});

describe('apiWhoami', () => {
  const opened = { member: 'm-1', org: ORG, slug: 'acme', role: 'editor', name: 'CI', daily_limit: 1000, used_today: 4 };

  it('says what the key is and what it may call', async () => {
    const { deps: d, rpc, lines } = deps({ api_open: { data: opened, error: null }, api_functions: { data: ['console_datasets', 'console_insight'], error: null } });
    const response = await apiWhoami(signedIn, d);
    expect(lines).toEqual([{ event: 'api.whoami', fields: { key: 'hk_1a2b3c4d', outcome: 'ok' } }]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { org: ORG, slug: 'acme', role: 'editor', name: 'CI', dailyLimit: 1000, usedToday: 4, functions: ['console_datasets', 'console_insight'] } });
    expect(rpc).toHaveBeenCalledWith('api_open', { p_key: KEY });
  });

  it('refuses a dead key and a spent day, and a malformed key without asking', async () => {
    for (const [state, status, error] of [
      ['28000', 401, 'signed_out'],
      ['HK429', 429, 'over_budget'],
    ] as const) {
      const { deps: d, lines } = deps({ api_open: { data: null, error: { code: state } } });
      const response = await apiWhoami(signedIn, d);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
      expect(lines).toEqual([{ event: 'api.whoami', fields: { key: 'hk_1a2b3c4d', outcome: error } }]);
    }
    const { deps: d, rpc } = deps();
    expect((await apiWhoami({ authorization: 'Bearer nope', caller: null }, d)).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuses an answer of the wrong shape', async () => {
    const { deps: d } = deps({ api_open: { data: opened, error: null }, api_functions: { data: 'console_datasets', error: null } });
    expect((await apiWhoami(signedIn, d)).status).toBe(502);
  });
});

describe('readBody', () => {
  const post = (body: string | null, headers: Record<string, string> = {}) => new Request('https://app.example/api/v1/rpc/console_datasets', { method: 'POST', body, headers });

  it('reads JSON, and an empty body as no arguments', async () => {
    expect(await readBody(post(`{"p_org":"${ORG}"}`))).toEqual({ ok: true, body: { p_org: ORG } });
    expect(await readBody(post(''))).toEqual({ ok: true, body: undefined });
    expect(await readBody(post(null))).toEqual({ ok: true, body: undefined });
  });

  it('refuses a body that is not JSON', async () => {
    const read = await readBody(post('p_org=1'));
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.response.status).toBe(400);
  });

  it('refuses a body over the limit, declared or found', async () => {
    const declared = await readBody(post('{}', { 'content-length': String(MAX_BODY_BYTES + 1) }));
    expect(declared.ok).toBe(false);
    if (!declared.ok) expect(declared.response.status).toBe(413);
    const found = await readBody(post(`"${'é'.repeat(MAX_BODY_BYTES / 2)}"`));
    expect(found.ok).toBe(false);
    if (!found.ok) expect(found.response.status).toBe(413);
    // Exactly at the limit is read.
    const at = await readBody(post(`"${'a'.repeat(MAX_BODY_BYTES - 2)}"`));
    expect(at.ok).toBe(true);
  });
});
