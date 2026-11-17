import { createRateLimiter } from '@hakemli/core';
import { DbError, type MediaGrant } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { LINK_SECONDS, getMedia, signMedia, type MediaDeps } from '../media';

const CONNECTION = '33333333-3333-4333-8333-333333333333';
const CTX = `connection:${CONNECTION}`;
const SIGNED = 'https://example-bucket.s3.eu-central-1.amazonaws.com/exports/a.mp4?X-Amz-Signature=secret-signature';
const GRANT_CONNECTION: MediaGrant['connection'] = { id: CONNECTION, provider: 's3', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null, externalId: 'hk_0123456789abcdef0123456789abcdef' };

function deps(over: Partial<MediaDeps> = {}) {
  const lines: string[] = [];
  const grant = vi.fn<MediaDeps['grant']>(async (_context, keys) => ({ connection: GRANT_CONNECTION, keys: keys.filter((key) => key.startsWith('exports/')) }));
  const sign = vi.fn<NonNullable<MediaDeps['sign']>>(async () => SIGNED);
  const all: MediaDeps = {
    userId: async () => 'user-1',
    grant,
    sign,
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => 0,
    log: (event, fields) => lines.push(JSON.stringify({ event, ...fields })),
    ...over,
  };
  return { deps: all, lines, grant, sign };
}

const url = (query: Record<string, string | undefined>) =>
  new URL(`https://app.example/api/media?${new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined)).toString()}`);

describe('GET /api/media', () => {
  it('answers 401 without a session, before anything else', async () => {
    const { deps: d, grant } = deps({ userId: async () => null });
    expect((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), d)).status).toBe(401);
    expect(grant).not.toHaveBeenCalled();
  });

  it('answers 400 for a key that is not a plain relative key, or a context it does not know', async () => {
    const { deps: d, grant } = deps();
    for (const query of [{ ctx: CTX, key: '../secret' }, { ctx: CTX, key: '/exports/a.mp4' }, { ctx: CTX, key: 'https://evil/x' }, { ctx: CTX }, { ctx: 'task:x', key: 'exports/a.mp4' }, { key: 'exports/a.mp4' }]) {
      expect((await getMedia(url(query), d)).status).toBe(400);
    }
    expect(grant).not.toHaveBeenCalled();
  });

  it('answers 404 for a key outside the member\'s organization or outside the connection\'s folder', async () => {
    const outsider = deps({ grant: async () => null });
    expect((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), outsider.deps)).status).toBe(404);
    const member = deps();
    expect((await getMedia(url({ ctx: CTX, key: 'other/a.mp4' }), member.deps)).status).toBe(404);
    expect(member.sign).not.toHaveBeenCalled();
  });

  it('asks the database under a task for the desk, the same way', async () => {
    const { deps: d, grant } = deps();
    const task = '7d1f3c2e-5a6b-4c8d-9e0f-1a2b3c4d5e6f';
    const response = await getMedia(url({ ctx: `task:${task}`, key: 'exports/a.mp4' }), d);
    expect(response.status).toBe(302);
    expect(grant).toHaveBeenCalledWith({ kind: 'task', id: task }, ['exports/a.mp4'], null);
  });

  it('passes on the connection a desk file is in, and refuses a source that is not a connection id', async () => {
    const { deps: d, grant } = deps();
    const task = '7d1f3c2e-5a6b-4c8d-9e0f-1a2b3c4d5e6f';
    const response = await getMedia(url({ ctx: `task:${task}`, key: 'exports/a.mp4', source: CONNECTION.toUpperCase() }), d);
    expect(response.status).toBe(302);
    expect(grant).toHaveBeenCalledWith({ kind: 'task', id: task }, ['exports/a.mp4'], CONNECTION);
    for (const source of ['', 'nope', `${CONNECTION}x`]) expect((await getMedia(url({ ctx: `task:${task}`, key: 'exports/a.mp4', source }), d)).status).toBe(400);
    expect(grant).toHaveBeenCalledTimes(1);
  });

  it('redirects to the signed link with a short private cache, asking the database first', async () => {
    const { deps: d, grant, sign } = deps();
    const response = await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), d);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(SIGNED);
    expect(response.headers.get('cache-control')).toBe('private, max-age=300');
    expect(grant).toHaveBeenCalledWith({ kind: 'connection', id: CONNECTION }, ['exports/a.mp4'], null);
    expect(sign).toHaveBeenCalledWith(GRANT_CONNECTION, 'exports/a.mp4', LINK_SECONDS);
  });

  it('answers 503 when signing fails, and the log line holds no link and no key', async () => {
    const failure = Object.assign(new Error(`could not sign ${SIGNED}`), { code: 'credentials_failed', detail: 'CustomerRoleDenied' });
    const { deps: d, lines } = deps({ sign: async () => Promise.reject(failure) });
    const response = await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), d);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('amazonaws');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toEqual({ event: 'media.sign_failed', connection: CONNECTION, code: 'credentials_failed', detail: 'CustomerRoleDenied' });
    for (const line of lines) for (const bad of ['http', 'amazonaws', 'X-Amz', 'exports/a.mp4']) expect(line).not.toContain(bad);
  });

  it('answers 503, and says why in the log, when this server cannot sign at all', async () => {
    const { deps: d, lines } = deps({ sign: null });
    expect((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), d)).status).toBe(503);
    expect(lines.map((line) => JSON.parse(line).event)).toEqual(['media.not_configured']);
  });

  it('reads a session the database refuses as no session, and a database that is down as 503', async () => {
    expect((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), deps({ grant: async () => Promise.reject(new DbError('signed_out')) }).deps)).status).toBe(401);
    expect((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), deps({ grant: async () => Promise.reject(new DbError('forbidden')) }).deps)).status).toBe(401);
    expect((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), deps({ grant: async () => Promise.reject(new DbError('unavailable')) }).deps)).status).toBe(503);
  });

  it('answers 429 when one person asks too often, before asking the database', async () => {
    const { deps: d, grant } = deps({ limiter: createRateLimiter({ limit: 2, windowMs: 60_000 }) });
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await getMedia(url({ ctx: CTX, key: 'exports/a.mp4' }), d)).status);
    expect(statuses).toEqual([302, 302, 429]);
    expect(grant).toHaveBeenCalledTimes(2);
  });
});

describe('POST /api/media/sign', () => {
  it('returns links for the keys the caller may read and leaves the others out', async () => {
    const { deps: d, grant } = deps({ sign: async (_c, key) => `https://example-bucket.s3.eu-central-1.amazonaws.com/${key}?sig` });
    const response = await signMedia({ ctx: CTX, keys: ['exports/a.mp4', 'exports/a.mp4', 'other/b.png', 'exports/c.png'] }, d);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body.expiresIn).toBe(LINK_SECONDS);
    expect(Object.keys(body.links)).toEqual(['exports/a.mp4', 'exports/c.png']);
    // Each key is asked for once.
    expect(grant).toHaveBeenCalledWith({ kind: 'connection', id: CONNECTION }, ['exports/a.mp4', 'other/b.png', 'exports/c.png'], null);
    await signMedia({ ctx: CTX, keys: ['exports/a.mp4'], source: CONNECTION }, d);
    expect(grant).toHaveBeenLastCalledWith({ kind: 'connection', id: CONNECTION }, ['exports/a.mp4'], CONNECTION);
  });

  it('answers 401, 400, 404 and 503 like the single route', async () => {
    expect((await signMedia({ ctx: CTX, keys: ['exports/a.mp4'] }, deps({ userId: async () => null }).deps)).status).toBe(401);
    for (const body of [null, {}, { ctx: CTX }, { ctx: CTX, keys: [] }, { ctx: CTX, keys: ['../x'] }, { ctx: 'nope', keys: ['exports/a.mp4'] }, { ctx: CTX, keys: ['exports/a.mp4'], source: 'nope' }, { ctx: CTX, keys: ['exports/a.mp4'], source: 7 }, { ctx: CTX, keys: Array.from({ length: 101 }, (_, i) => `exports/${i}.png`) }]) {
      expect((await signMedia(body, deps().deps)).status).toBe(400);
    }
    expect((await signMedia({ ctx: CTX, keys: ['exports/a.mp4'] }, deps({ grant: async () => null }).deps)).status).toBe(404);
    expect((await signMedia({ ctx: CTX, keys: ['exports/a.mp4'] }, deps({ sign: async () => Promise.reject(new Error('x')) }).deps)).status).toBe(503);
  });
});
