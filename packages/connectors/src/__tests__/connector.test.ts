import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConnector } from '../connector';
import { ConnectorError } from '../errors';
import type { CredentialSource } from '../credentials';
import type { GcsAccess } from '../gcsAccess';
import { connection, expectClean, fixedNow, rejection, sourceOf, SECRET, SESSION_TOKEN, staticCredentials, temporaryCredentials } from './fixtures';

afterEach(() => vi.restoreAllMocks());

const conn = connection();
const staticConnector = () => createConnector({ source: sourceOf(staticCredentials()) });

/** Replaces S3Client.prototype.send; `handler` receives the command. */
function mockS3(handler: (command: unknown) => unknown) {
  const commands: unknown[] = [];
  vi.spyOn(S3Client.prototype, 'send').mockImplementation((async (command: unknown) => {
    commands.push(command);
    return handler(command);
  }) as never);
  return commands;
}
const input = (command: unknown) => (command as { input: Record<string, unknown> }).input;
const awsError = (name: string, status?: number) => Object.assign(new Error(`upstream text ${SECRET}`), { name, $metadata: { httpStatusCode: status } });
const body = (bytes: Uint8Array) => ({ ContentLength: bytes.length, Body: { transformToByteArray: async () => bytes } });

describe('presignGet', () => {
  it('signs a regional https link with the default lifetime of 900 s and no secret in it', async () => {
    const url = new URL(await staticConnector().presignGet(conn, 'exports/2026/a.mp4'));
    expect(url.protocol).toBe('https:');
    expect(url.hostname).toBe('example-bucket.s3.eu-central-1.amazonaws.com');
    expect(url.pathname).toBe('/exports/2026/a.mp4');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.toString()).not.toContain(SECRET);
  });

  it('allows up to 3600 s with static credentials and refuses more', async () => {
    const connector = staticConnector();
    expect(new URL(await connector.presignGet(conn, 'exports/2026/a.mp4', { expiresIn: 3600 })).searchParams.get('X-Amz-Expires')).toBe('3600');
    const error = await rejection(connector.presignGet(conn, 'exports/2026/a.mp4', { expiresIn: 3601 }));
    expect((error as ConnectorError).code).toBe('invalid_options');
  });

  it.each([0, -5, 1.5, Number.NaN])('refuses the lifetime %s', async (expiresIn) => {
    const error = await rejection(staticConnector().presignGet(conn, 'exports/2026/a.mp4', { expiresIn }));
    expect((error as ConnectorError).code).toBe('invalid_options');
  });

  it('allows at most 2700 s with temporary credentials', async () => {
    const clock = fixedNow();
    const connector = createConnector({ source: sourceOf(temporaryCredentials(clock.at(3600))), now: clock.now });
    const ok = new URL(await connector.presignGet(conn, 'exports/2026/a.mp4', { expiresIn: 2700 }));
    expect(ok.searchParams.get('X-Amz-Expires')).toBe('2700');
    expect(ok.searchParams.get('X-Amz-Security-Token')).toBe(SESSION_TOKEN);
    const error = await rejection(connector.presignGet(conn, 'exports/2026/a.mp4', { expiresIn: 2701 }));
    expectClean(error);
    expect(error.code).toBe('invalid_options');
  });

  it('never signs a link that outlives the credentials, whatever the source returns', async () => {
    const clock = fixedNow();
    const connector = createConnector({ source: sourceOf(temporaryCredentials(clock.at(600))), now: clock.now });
    const error = await rejection(connector.presignGet(conn, 'exports/2026/a.mp4', { expiresIn: 900 }));
    expectClean(error);
    expect(error.code).toBe('credentials_failed');
  });

  it('tells the source how long the link must stay valid', async () => {
    const credentialsFor = vi.fn(async () => staticCredentials());
    const source: CredentialSource = { kind: 'static-dev', credentialsFor };
    await createConnector({ source }).presignGet(conn, 'exports/2026/a.mp4', { expiresIn: 1200 });
    expect(credentialsFor).toHaveBeenCalledWith(expect.objectContaining({ id: 'conn-1' }), { validForSeconds: 1200 });
  });

  it.each([
    ['outside the prefix', 'other/a.mp4'],
    ['the prefix itself', 'exports/2026'],
    ['a sibling that shares the characters', 'exports/20269/a.mp4'],
    ['traversal', 'exports/2026/../secret.mp4'],
    ['encoded traversal', 'exports/2026/%2e%2e/secret.mp4'],
    ['a leading slash', '/exports/2026/a.mp4'],
    ['empty', ''],
  ])('refuses a key that is %s', async (_name, key) => {
    const error = await rejection(staticConnector().presignGet(conn, key));
    expectClean(error);
    expect(error.code).toBe('invalid_key');
  });

  it('refuses an invalid connection before touching the source', async () => {
    const credentialsFor = vi.fn(async () => staticCredentials());
    const error = await rejection(createConnector({ source: { kind: 'static-dev', credentialsFor } }).presignGet({ ...conn, bucket: 'Bad Bucket' }, 'exports/2026/a.mp4'));
    expect((error as ConnectorError).code).toBe('invalid_connection');
    expect(credentialsFor).not.toHaveBeenCalled();
  });

  it('turns a source failure that is not a ConnectorError into a clean credentials_failed', async () => {
    const source: CredentialSource = { kind: 'static-dev', credentialsFor: async () => { throw new Error(`leak ${SECRET}`); } };
    const error = await rejection(createConnector({ source }).presignGet(conn, 'exports/2026/a.mp4'));
    expectClean(error);
    expect(error.code).toBe('credentials_failed');
  });

  it('passes a source refusal through unchanged', async () => {
    const source: CredentialSource = { kind: 'static-dev', credentialsFor: async () => { throw new ConnectorError('source_refused'); } };
    const error = await rejection(createConnector({ source }).presignGet(conn, 'exports/2026/a.mp4'));
    expect((error as ConnectorError).code).toBe('source_refused');
  });
});

describe('list', () => {
  const page = (keys: string[], extra: Record<string, unknown> = {}) => ({
    Contents: keys.map((Key, i) => ({ Key, Size: 10 + i, LastModified: new Date('2026-01-01T00:00:00Z') })),
    ...extra,
  });

  it('lists under the connection prefix with a trailing slash and the default limit', async () => {
    const commands = mockS3(() => page(['exports/2026/a.mp4', 'exports/2026/b.png']));
    const result = await staticConnector().list(conn);
    expect(commands[0]).toBeInstanceOf(ListObjectsV2Command);
    expect(input(commands[0])).toMatchObject({ Bucket: 'example-bucket', Prefix: 'exports/2026/', MaxKeys: 100 });
    expect(result.objects.map((o) => o.key)).toEqual(['exports/2026/a.mp4', 'exports/2026/b.png']);
    expect(result.objects[0]).toMatchObject({ size: 10, lastModified: new Date('2026-01-01T00:00:00Z') });
    expect(result.cursor).toBeUndefined();
  });

  it('accepts a narrower prefix under the connection prefix', async () => {
    const commands = mockS3(() => page([]));
    await staticConnector().list(conn, { prefix: 'exports/2026/run-1/' });
    expect(input(commands[0]).Prefix).toBe('exports/2026/run-1/');
    await staticConnector().list(conn, { prefix: 'exports/2026/ru' });
    expect(input(commands[1]).Prefix).toBe('exports/2026/ru');
    await staticConnector().list(conn, { prefix: 'exports/2026' });
    expect(input(commands[2]).Prefix).toBe('exports/2026/');
  });

  it.each([
    ['a parent folder', 'exports'],
    ['a sibling folder', 'exports/2027/'],
    ['a prefix that merely starts with the same characters', 'exports/20269'],
    ['the whole bucket', ''],
    ['traversal', 'exports/2026/../2027'],
  ])('refuses a requested prefix that is %s and sends nothing', async (_name, prefix) => {
    const commands = mockS3(() => page([]));
    const error = await rejection(staticConnector().list(conn, { prefix }));
    expect((error as ConnectorError).code).toBe('invalid_key');
    expect(commands).toHaveLength(0);
  });

  it.each([0, -1, 1001, 2.5])('refuses the limit %s', async (limit) => {
    mockS3(() => page([]));
    const error = await rejection(staticConnector().list(conn, { limit }));
    expect((error as ConnectorError).code).toBe('invalid_options');
  });

  it('accepts the maximum limit of 1000', async () => {
    const commands = mockS3(() => page([]));
    await staticConnector().list(conn, { limit: 1000 });
    expect(input(commands[0]).MaxKeys).toBe(1000);
  });

  it('drops returned keys that are not under the connection prefix', async () => {
    mockS3(() => page(['exports/2026/a.mp4', 'exports/20269/b.mp4', 'other/c.mp4', 'exports/2026/', 'exports/2026/../d.mp4']));
    const result = await staticConnector().list(conn);
    expect(result.objects.map((o) => o.key)).toEqual(['exports/2026/a.mp4']);
  });

  it('passes the cursor through and returns the next one only when truncated', async () => {
    const commands = mockS3(() => page(['exports/2026/a.mp4'], { IsTruncated: true, NextContinuationToken: 'next-token' }));
    const result = await staticConnector().list(conn, { cursor: 'cursor-1' });
    expect(input(commands[0]).ContinuationToken).toBe('cursor-1');
    expect(result.cursor).toBe('next-token');
    mockS3(() => page(['exports/2026/a.mp4'], { IsTruncated: false, NextContinuationToken: 'ignored' }));
    expect((await staticConnector().list(conn)).cursor).toBeUndefined();
  });

  it('maps AccessDenied without the upstream text', async () => {
    mockS3(() => { throw awsError('AccessDenied', 403); });
    const error = await rejection(staticConnector().list(conn));
    expectClean(error);
    expect(error.code).toBe('access_denied');
  });
});

describe('head', () => {
  it('returns the metadata of an object', async () => {
    const commands = mockS3(() => ({ ContentLength: 42, ContentType: 'video/mp4', ETag: '"abc"', LastModified: new Date('2026-02-02T00:00:00Z') }));
    const result = await staticConnector().head(conn, 'exports/2026/a.mp4');
    expect(commands[0]).toBeInstanceOf(HeadObjectCommand);
    expect(result).toEqual({ size: 42, contentType: 'video/mp4', etag: '"abc"', lastModified: new Date('2026-02-02T00:00:00Z') });
  });

  it('returns null for a missing object', async () => {
    mockS3(() => { throw awsError('NotFound', 404); });
    await expect(staticConnector().head(conn, 'exports/2026/missing.mp4')).resolves.toBeNull();
  });

  it('throws access_denied rather than null on a 403', async () => {
    mockS3(() => { throw awsError('Forbidden', 403); });
    const error = await rejection(staticConnector().head(conn, 'exports/2026/a.mp4'));
    expectClean(error);
    expect(error.code).toBe('access_denied');
  });

  it('refuses a key outside the prefix without calling S3', async () => {
    const commands = mockS3(() => ({}));
    const error = await rejection(staticConnector().head(conn, 'other/a.mp4'));
    expect((error as ConnectorError).code).toBe('invalid_key');
    expect(commands).toHaveLength(0);
  });
});

describe('readRange', () => {
  it('reads inclusive offsets', async () => {
    const commands = mockS3(() => body(new Uint8Array([1, 2, 3])));
    const bytes = await staticConnector().readRange(conn, 'exports/2026/a.mp4', { start: 0, end: 2 });
    expect(commands[0]).toBeInstanceOf(GetObjectCommand);
    expect(input(commands[0]).Range).toBe('bytes=0-2');
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
  });

  it('allows exactly 8 MiB and refuses one byte more, without calling S3', async () => {
    const commands = mockS3(() => body(new Uint8Array(1)));
    const eight = 8 * 1024 * 1024;
    await staticConnector().readRange(conn, 'exports/2026/a.mp4', { start: 10, end: 10 + eight - 1 });
    expect(commands).toHaveLength(1);
    const error = await rejection(staticConnector().readRange(conn, 'exports/2026/a.mp4', { start: 0, end: eight }));
    expect((error as ConnectorError).code).toBe('range_too_large');
    expect(commands).toHaveLength(1);
  });

  it.each([
    [-1, 5],
    [5, 4],
    [0.5, 3],
    [0, Number.NaN],
    [0, Number.POSITIVE_INFINITY],
  ])('refuses the offsets %s-%s', async (start, end) => {
    const commands = mockS3(() => body(new Uint8Array(1)));
    const error = await rejection(staticConnector().readRange(conn, 'exports/2026/a.mp4', { start, end }));
    expect((error as ConnectorError).code).toBe('invalid_range');
    expect(commands).toHaveLength(0);
  });

  it('does not read a body that S3 returns larger than the cap (a server that ignores Range)', async () => {
    const transformToByteArray = vi.fn(async () => new Uint8Array(1));
    mockS3(() => ({ ContentLength: 9 * 1024 * 1024, Body: { transformToByteArray } }));
    const error = await rejection(staticConnector().readRange(conn, 'exports/2026/a.mp4', { start: 0, end: 10 }));
    expect((error as ConnectorError).code).toBe('range_too_large');
    expect(transformToByteArray).not.toHaveBeenCalled();
  });

  it('maps a missing key and an unsatisfiable range', async () => {
    mockS3(() => { throw awsError('NoSuchKey', 404); });
    expect(((await rejection(staticConnector().readRange(conn, 'exports/2026/a.mp4', { start: 0, end: 1 }))) as ConnectorError).code).toBe('not_found');
    mockS3(() => { throw awsError('InvalidRange', 416); });
    expect(((await rejection(staticConnector().readRange(conn, 'exports/2026/a.mp4', { start: 0, end: 1 }))) as ConnectorError).code).toBe('invalid_range');
  });

  it('refuses a key outside the prefix', async () => {
    const error = await rejection(staticConnector().readRange(conn, 'exports/2026/../x', { start: 0, end: 1 }));
    expect((error as ConnectorError).code).toBe('invalid_key');
  });
});

describe('checkConnection', () => {
  it('runs the whole check through the connector with real signing and an injected fetch', async () => {
    mockS3((command) => {
      if (command instanceof ListObjectsV2Command) return { Contents: [{ Key: 'exports/2026/a.mp4', Size: 50 }] };
      return body(new Uint8Array(10));
    });
    const urls: string[] = [];
    const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      urls.push(String(url));
      return init?.method === 'OPTIONS'
        ? new Response(null, { status: 200, headers: { 'access-control-allow-origin': 'https://app.example.com' } })
        : new Response(null, { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-0/50' } });
    });
    const connector = createConnector({ source: sourceOf(staticCredentials()), fetch: fetchStub as unknown as typeof fetch });
    const result = await connector.checkConnection(conn, { origins: ['https://app.example.com'] });
    expect(result).toMatchObject({ ok: true, sampleKey: 'exports/2026/a.mp4' });
    expect(urls.every((u) => new URL(u).hostname.endsWith('.amazonaws.com'))).toBe(true);
  });

  it('refuses an invalid connection', async () => {
    const error = await rejection(staticConnector().checkConnection({ ...conn, prefix: '' }, { origins: [] }));
    expect((error as ConnectorError).code).toBe('invalid_connection');
  });
});

describe('a connector with Google Cloud Storage', () => {
  const gcsConn = { provider: 'gcs' as const, id: 'conn-gcs', bucket: 'example_renders', prefix: 'exports/2026', externalId: 'hk_0123456789abcdef0123456789abcdef' };
  const access: GcsAccess = { kind: 'adc', reader: 'hakemli-reader@hakemli-test.iam.gserviceaccount.com', readerToken: async () => 'reader-token', signBlob: async () => new Uint8Array([1, 2, 3]) };
  const google = vi.fn(async (url: string | URL | Request) => (String(url).includes('.hakemli-') ? new Response('{}', { status: 200 }) : new Response(null, { status: 599 })));

  it('signs a Google Cloud Storage link under the same lifetime rules, and leaves S3 to S3', async () => {
    const connector = createConnector({ source: sourceOf(staticCredentials()), gcs: access, fetch: google as unknown as typeof fetch });
    const url = new URL(await connector.presignGet(gcsConn, 'exports/2026/a.mp4'));
    expect(`${url.origin}${url.pathname}`).toBe('https://storage.googleapis.com/example_renders/exports/2026/a.mp4');
    expect(url.searchParams.get('X-Goog-Expires')).toBe('900');
    expect(url.searchParams.get('X-Goog-Signature')).toBe('010203');
    expect(await rejection(connector.presignGet(gcsConn, 'exports/2026/a.mp4', { expiresIn: 3601 }))).toMatchObject({ code: 'invalid_options' });
    expect(await rejection(connector.presignGet(gcsConn, 'elsewhere/a.mp4'))).toMatchObject({ code: 'invalid_key' });
    expect(new URL(await connector.presignGet(conn, 'exports/2026/a.mp4')).hostname).toBe('example-bucket.s3.eu-central-1.amazonaws.com');
  });

  it('fails a connection by name when this server has no way into its cloud', async () => {
    const s3Only = createConnector({ source: sourceOf(staticCredentials()) });
    expect(await rejection(s3Only.presignGet(gcsConn, 'exports/2026/a.mp4'))).toMatchObject({ code: 'credentials_failed', detail: 'NotConfigured' });
    const gcsOnly = createConnector({ gcs: access, fetch: google as unknown as typeof fetch });
    expect(await rejection(gcsOnly.head(conn, 'exports/2026/a.mp4'))).toMatchObject({ code: 'credentials_failed', detail: 'NotConfigured' });
    expect(await gcsOnly.checkConnection(conn, { origins: [] })).toMatchObject({ ok: false, failed: 'credentials', code: 'not_configured' });
    expect(() => createConnector({})).toThrow(ConnectorError);
  });
});

