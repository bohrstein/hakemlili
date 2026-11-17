import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { GcsConnection } from '../connection';
import { ConnectorError } from '../errors';
import type { GcsAccess } from '../gcsAccess';
import { OWNERSHIP_TTL_MS, createGcsStorage, encodeRfc3986, gcsSigningParts } from '../gcsStorage';
import { rejection } from './fixtures';

const READER = 'hakemli-reader@hakemli-test.iam.gserviceaccount.com';
const READER_TOKEN = 'fake-reader-access-token-ya29';
const EXTERNAL_ID = 'hk_0123456789abcdef0123456789abcdef';
const AT = new Date('2026-11-15T12:00:00.000Z');
const MARKER = `https://storage.googleapis.com/storage/v1/b/example_renders/o/${encodeURIComponent(`exports/2026/.hakemli-${EXTERNAL_ID}`)}?fields=name`;

const conn = (over: Partial<GcsConnection> = {}): GcsConnection => ({ provider: 'gcs', id: 'conn-gcs', bucket: 'example_renders', prefix: 'exports/2026', externalId: EXTERNAL_ID, ...over });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

function setup(route: (url: string, init: RequestInit) => Response | undefined = () => undefined, clock = { now: AT.getTime() }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const href = String(url);
    calls.push({ url: href, init });
    const answer = route(href, init);
    if (answer) return answer;
    if (href === MARKER) return json({ name: 'marker' });
    return new Response(null, { status: 599 });
  });
  const signBlob = vi.fn(async (bytes: Uint8Array) => new Uint8Array(sign('sha256', bytes, privateKey)));
  const access: GcsAccess = { kind: 'adc', reader: READER, readerToken: async () => READER_TOKEN, signBlob };
  const storage = createGcsStorage({ access, fetch: fetchMock as unknown as typeof fetch, now: () => new Date(clock.now) });
  return { storage, calls, signBlob, clock };
}

describe('a V4 signed link', () => {
  it('is built from Google\'s canonical request: path-style, every reserved character encoded, only host signed', () => {
    const parts = gcsSigningParts({ reader: READER, bucket: 'example_renders', key: "exports/2026/a b+(1)*'ç.mp4", expiresIn: 900, at: AT });
    expect(parts.path).toBe('/example_renders/exports/2026/a%20b%2B%281%29%2A%27%C3%A7.mp4');
    expect(parts.query).toBe(
      'X-Goog-Algorithm=GOOG4-RSA-SHA256' +
        `&X-Goog-Credential=hakemli-reader%40hakemli-test.iam.gserviceaccount.com%2F20261115%2Fauto%2Fstorage%2Fgoog4_request` +
        '&X-Goog-Date=20261115T120000Z&X-Goog-Expires=900&X-Goog-SignedHeaders=host',
    );
    expect(parts.canonicalRequest).toBe(['GET', parts.path, parts.query, 'host:storage.googleapis.com', '', 'host', 'UNSIGNED-PAYLOAD'].join('\n'));
    expect(parts.stringToSign).toBe(
      ['GOOG4-RSA-SHA256', '20261115T120000Z', '20261115/auto/storage/goog4_request', createHash('sha256').update(parts.canonicalRequest).digest('hex')].join('\n'),
    );
  });

  it('carries the reader\'s signature of that string, in hex, which the reader\'s public key verifies', async () => {
    const { storage, signBlob } = setup();
    const url = await storage.presignGet(conn(), 'exports/2026/a b.mp4', 900);
    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe('https://storage.googleapis.com/example_renders/exports/2026/a%20b.mp4');
    expect(parsed.searchParams.get('X-Goog-Expires')).toBe('900');
    const signature = parsed.searchParams.get('X-Goog-Signature') ?? '';
    expect(signature).toMatch(/^[0-9a-f]{512}$/);
    const { stringToSign } = gcsSigningParts({ reader: READER, bucket: 'example_renders', key: 'exports/2026/a b.mp4', expiresIn: 900, at: AT });
    expect(Buffer.from(signBlob.mock.calls[0]?.[0] ?? []).toString()).toBe(stringToSign);
    expect(verify('sha256', Buffer.from(stringToSign), publicKey, Buffer.from(signature, 'hex'))).toBe(true);
  });

  it('encodes as RFC 3986 says', () => {
    expect(encodeRfc3986("a-b_c.d~e f/g@h!'()*")).toBe('a-b_c.d~e%20f%2Fg%40h%21%27%28%29%2A');
  });
});

describe('the marker file', () => {
  it('is looked for before anything is signed or read, and nothing is when it is not there', async () => {
    const { storage, signBlob, calls } = setup((url) => (url === MARKER ? json({ error: { code: 404 } }, 404) : undefined));
    for (const work of [storage.presignGet(conn(), 'exports/2026/a.mp4', 900), storage.list(conn(), 'exports/2026/', 10), storage.head(conn(), 'exports/2026/a.mp4'), storage.readRange(conn(), 'exports/2026/a.mp4', { start: 0, end: 9 }, 100)]) {
      expect(await rejection(work)).toMatchObject({ code: 'source_refused', detail: 'NoOwnershipMarker' });
    }
    expect(signBlob).not.toHaveBeenCalled();
    expect(new Set(calls.map((call) => call.url))).toEqual(new Set([MARKER]));
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${READER_TOKEN}`);
  });

  it('is trusted for ten minutes once found, per connection, folder and external id', async () => {
    const { storage, calls, clock } = setup();
    await storage.presignGet(conn(), 'exports/2026/a.mp4', 900);
    await storage.presignGet(conn(), 'exports/2026/b.mp4', 900);
    expect(calls.filter((call) => call.url === MARKER)).toHaveLength(1);
    // Another external id is another marker, looked for on its own.
    await rejection(storage.presignGet(conn({ externalId: 'hk_ffffffffffffffffffffffffffffffff' }), 'exports/2026/a.mp4', 900));
    expect(calls).toHaveLength(2);
    clock.now = AT.getTime() + OWNERSHIP_TTL_MS + 1;
    await storage.presignGet(conn(), 'exports/2026/a.mp4', 900);
    expect(calls.filter((call) => call.url === MARKER)).toHaveLength(2);
  });

  it('reports a refused read of the marker as access denied', async () => {
    const { storage } = setup((url) => (url === MARKER ? json({}, 403) : undefined));
    expect(await rejection(storage.verifyOwnership(conn()))).toMatchObject({ code: 'access_denied', detail: 'Http403' });
  });
});

describe('reading the bucket', () => {
  it('lists the folder through the JSON API and keeps only keys inside it', async () => {
    const { storage, calls } = setup((url) =>
      url.includes('/o?')
        ? json({
            items: [
              { name: 'exports/2026/a.mp4', size: '120', updated: '2026-11-01T10:00:00.000Z' },
              { name: 'exports/2026-other/x.mp4', size: '5' },
              { name: 'exports/2026/../secret', size: '5' },
            ],
            nextPageToken: 'next-page',
          })
        : undefined,
    );
    const listed = await storage.list(conn(), 'exports/2026/', 50, 'page-2');
    expect(listed).toEqual({ objects: [{ key: 'exports/2026/a.mp4', size: 120, lastModified: new Date('2026-11-01T10:00:00.000Z') }], cursor: 'next-page' });
    const url = new URL(calls.find((call) => call.url.includes('/o?'))?.url ?? '');
    expect(url.pathname).toBe('/storage/v1/b/example_renders/o');
    expect(Object.fromEntries(url.searchParams)).toEqual({ prefix: 'exports/2026/', maxResults: '50', fields: 'items(name,size,updated),nextPageToken', pageToken: 'page-2' });
  });

  it('reads an object\'s metadata, and nothing for a missing one', async () => {
    const meta = `https://storage.googleapis.com/storage/v1/b/example_renders/o/${encodeURIComponent('exports/2026/a.mp4')}?fields=size,contentType,etag,updated`;
    const { storage } = setup((url) => (url === meta ? json({ size: '2048', contentType: 'video/mp4', etag: 'CJ', updated: '2026-11-01T10:00:00Z' }) : url.includes('missing') ? json({}, 404) : undefined));
    expect(await storage.head(conn(), 'exports/2026/a.mp4')).toEqual({ size: 2048, contentType: 'video/mp4', etag: 'CJ', lastModified: new Date('2026-11-01T10:00:00Z') });
    expect(await storage.head(conn(), 'exports/2026/missing.mp4')).toBeNull();
  });

  it('reads a range of bytes, and never more than the cap', async () => {
    const media = `https://storage.googleapis.com/storage/v1/b/example_renders/o/${encodeURIComponent('exports/2026/a.mp4')}?alt=media`;
    const { storage, calls } = setup((url) => (url === media ? new Response(new Uint8Array(10), { status: 206, headers: { 'content-length': '10' } }) : undefined));
    expect((await storage.readRange(conn(), 'exports/2026/a.mp4', { start: 0, end: 9 }, 100)).byteLength).toBe(10);
    expect((calls.find((call) => call.url === media)?.init.headers as Record<string, string>).Range).toBe('bytes=0-9');

    const whole = setup((url) => (url === media ? new Response(new Uint8Array(500), { status: 200, headers: { 'content-length': '500' } }) : undefined));
    expect(await rejection(whole.storage.readRange(conn(), 'exports/2026/a.mp4', { start: 0, end: 9 }, 100))).toMatchObject({ code: 'range_too_large' });
    const undeclared = setup((url) => (url === media ? new Response(new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array(80)), c.enqueue(new Uint8Array(80)), c.close()) }), { status: 200 }) : undefined));
    expect(await rejection(undeclared.storage.readRange(conn(), 'exports/2026/a.mp4', { start: 0, end: 9 }, 100))).toMatchObject({ code: 'range_too_large' });
  });

  it('maps Google\'s answers to our codes, and a network failure without its message', async () => {
    const statuses: [number, string][] = [[403, 'access_denied'], [401, 'access_denied'], [416, 'invalid_range'], [500, 'upstream_failed']];
    for (const [status, code] of statuses) {
      const { storage } = setup((url) => (url.includes('/o?') ? json({ error: { message: 'secret detail' } }, status) : undefined));
      const error = await rejection(storage.list(conn(), 'exports/2026/', 10));
      expect(error).toBeInstanceOf(ConnectorError);
      expect(error).toMatchObject({ code, detail: `Http${status}` });
      expect(String(error)).not.toContain('secret detail');
    }
    const offline = setup((url) => {
      if (url.includes('/o?')) throw new Error(`getaddrinfo failed ${url}`);
      return undefined;
    });
    const error = await rejection(offline.storage.list(conn(), 'exports/2026/', 10));
    expect(error).toMatchObject({ code: 'upstream_failed', detail: 'Network' });
    expect(String(error)).not.toContain('storage.googleapis.com');
  });
});
