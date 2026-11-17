import { describe, expect, it, vi } from 'vitest';
import { assertAwsUrl, assertStorageUrl, runConnectionCheck, type CheckResult } from '../check';
import { ConnectorError } from '../errors';
import type { ListedObject } from '../connector';
import { connection, EXTERNAL_ID, expectClean, SECRET, staticCredentials } from './fixtures';

const ORIGIN = 'https://app.example.com';
const SIGNED = 'https://example-bucket.s3.eu-central-1.amazonaws.com/exports/2026/a.mp4?X-Amz-Signature=sigsigsig';
const obj = (key: string, size = 100): ListedObject => ({ key, size, lastModified: null });

type Overrides = {
  credentials?: () => Promise<unknown>;
  list?: () => Promise<{ objects: ListedObject[] }>;
  readRange?: () => Promise<Uint8Array>;
  presignGet?: () => Promise<string>;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
};

const answer = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });
const goodGet = () => answer(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-0/100' });
const goodOptions = () => answer(200, { 'access-control-allow-origin': ORIGIN });
const routed = (get: () => Response = goodGet, options: () => Response = goodOptions) => async (_url: string, init: RequestInit) => (init.method === 'OPTIONS' ? options() : get());

function run(over: Overrides = {}, origins: string[] = [ORIGIN]): Promise<CheckResult> {
  const fetchMock = vi.fn(over.fetch ?? routed());
  return runConnectionCheck(
    {
      source: { kind: 'static-dev', credentialsFor: (over.credentials ?? (async () => staticCredentials())) as never },
      connector: {
        list: over.list ?? (async () => ({ objects: [obj('exports/2026/a.mp4')] })),
        readRange: over.readRange ?? (async () => new Uint8Array(10)),
        presignGet: over.presignGet ?? (async () => SIGNED),
      },
      fetch: fetchMock as unknown as typeof fetch,
    },
    connection(),
    { origins },
  );
}

const denied = () => Promise.reject(new ConnectorError('access_denied'));
const failedWith = (result: CheckResult) => {
  if (result.ok) throw new Error('expected a failure');
  return result;
};

describe('runConnectionCheck: happy path', () => {
  it('passes every check in order and reports the sample key', async () => {
    const result = await run();
    expect(result).toEqual({
      ok: true,
      sampleKey: 'exports/2026/a.mp4',
      passed: ['credentials', 'list', 'get_object', 'signed_link', 'cors', 'content_type', 'range'],
      skipped: [],
    });
  });

  it('prefers the first media key and skips empty objects', async () => {
    const result = await run({ list: async () => ({ objects: [obj('exports/2026/empty.mp4', 0), obj('exports/2026/readme'), obj('exports/2026/b.PNG'), obj('exports/2026/c.mp4')] }) });
    expect(result.ok && result.sampleKey).toBe('exports/2026/b.PNG');
  });

  it('falls back to the first non-empty object and then skips content_type instead of failing', async () => {
    const result = await run({
      list: async () => ({ objects: [obj('exports/2026/blob.bin')] }),
      fetch: routed(() => answer(206, { 'content-type': 'binary/octet-stream', 'content-range': 'bytes 0-0/100' })),
    });
    expect(result).toEqual({ ok: true, sampleKey: 'exports/2026/blob.bin', passed: ['credentials', 'list', 'get_object', 'signed_link', 'cors', 'range'], skipped: ['content_type'] });
  });

  it('skips cors when no origin is given', async () => {
    const result = await run({}, []);
    expect(result.ok && result.skipped).toEqual(['cors']);
  });

  it('accepts a wildcard origin answer and a content type with parameters', async () => {
    const result = await run({ fetch: routed(() => answer(206, { 'content-type': 'text/plain; charset=utf-8', 'content-range': 'bytes 0-0/9' }), () => answer(204, { 'access-control-allow-origin': '*' })) });
    expect(result.ok).toBe(true);
  });

  it('sends the documented requests', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    await run({ fetch: async (url, init) => { calls.push({ url, init }); return init.method === 'OPTIONS' ? goodOptions() : goodGet(); } });
    expect(calls[0]?.init).toMatchObject({ method: 'GET', headers: { Range: 'bytes=0-0' }, redirect: 'manual' });
    expect(calls[1]?.init).toMatchObject({
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range' },
    });
  });

  it('cancels every response body', async () => {
    const cancel = vi.fn(async () => undefined);
    const withBody = (status: number, headers: Record<string, string>) => ({ status, headers: new Headers(headers), body: { cancel } }) as unknown as Response;
    await run({ fetch: async (_u, init) => (init.method === 'OPTIONS' ? withBody(200, { 'access-control-allow-origin': ORIGIN }) : withBody(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-0/9' })) });
    expect(cancel).toHaveBeenCalledTimes(2);
  });
});

describe('runConnectionCheck: one failure per code', () => {
  it('trust_or_external_id: the customer role cannot be assumed', async () => {
    const result = failedWith(await run({ credentials: () => Promise.reject(new ConnectorError('credentials_failed', { detail: 'CustomerRoleDenied' })) }));
    expect(result).toEqual({
      ok: false, failed: 'credentials', code: 'trust_or_external_id', passed: [],
      reason: "The customer's role could not be assumed: its trust policy or the external id is wrong.",
    });
  });

  it('credentials_unavailable: the source cannot provide credentials', async () => {
    const result = failedWith(await run({ credentials: () => Promise.reject(new ConnectorError('source_refused')) }));
    expect(result).toEqual({
      ok: false, failed: 'credentials', code: 'credentials_unavailable', passed: [],
      reason: 'Credentials for this connection could not be obtained from the credential source.',
    });
  });

  it('list_denied: s3:ListBucket is missing', async () => {
    const result = failedWith(await run({ list: denied }));
    expect(result).toEqual({
      ok: false, failed: 'list', code: 'list_denied', passed: ['credentials'],
      reason: 'Listing keys was denied: s3:ListBucket is missing for the prefix, or the prefix is wrong.',
    });
  });

  it('wrong_region: the bucket lives in another region than the connection says', async () => {
    const result = failedWith(await run({ list: () => Promise.reject(new ConnectorError('wrong_region')) }));
    expect(result).toEqual({
      ok: false, failed: 'list', code: 'wrong_region', passed: ['credentials'],
      reason: 'The bucket is in another region than the one saved with the connection.',
    });
  });

  it('prefix_empty: nothing readable under the prefix', async () => {
    const result = failedWith(await run({ list: async () => ({ objects: [obj('exports/2026/empty', 0)] }) }));
    expect(result).toEqual({
      ok: false, failed: 'list', code: 'prefix_empty', passed: ['credentials'],
      reason: 'No non-empty object was found under the prefix, so there is nothing to check.',
    });
  });

  it('upstream_failed: listing fails for another reason', async () => {
    const result = failedWith(await run({ list: () => Promise.reject(new ConnectorError('upstream_failed')) }));
    expect(result).toMatchObject({ failed: 'list', code: 'upstream_failed' });
  });

  it('get_denied: s3:GetObject is missing', async () => {
    const result = failedWith(await run({ readRange: denied }));
    expect(result).toEqual({
      ok: false, failed: 'get_object', code: 'get_denied', passed: ['credentials', 'list'],
      reason: 'Reading an object was denied: s3:GetObject is missing for the prefix (or a KMS key blocks it).',
    });
  });

  it('link_blocked: the signed link is refused', async () => {
    const result = failedWith(await run({ fetch: routed(() => answer(403)) }));
    expect(result).toEqual({
      ok: false, failed: 'signed_link', code: 'link_blocked', passed: ['credentials', 'list', 'get_object'],
      reason: 'The signed link was refused with status 403: a bucket policy, a network rule or encryption blocks it.',
    });
  });

  it('link_blocked: a redirect is not followed and counts as blocked', async () => {
    expect(failedWith(await run({ fetch: routed(() => answer(301)) })).code).toBe('link_blocked');
  });

  it('link_blocked: a network error is reported without its text (which can carry the URL)', async () => {
    const result = failedWith(await run({ fetch: async () => { throw new Error(`connect failed for ${SIGNED}`); } }));
    expect(result.code).toBe('link_blocked');
    expect(result.reason).not.toContain('X-Amz-Signature');
    expect(result.reason).not.toContain('amazonaws');
  });

  it('cors_missing: the preflight is refused or names another origin', async () => {
    const refused = failedWith(await run({ fetch: routed(goodGet, () => answer(403)) }));
    expect(refused).toEqual({
      ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials', 'list', 'get_object', 'signed_link'],
      reason: `The bucket's CORS rule does not allow GET with a Range header from ${ORIGIN}.`,
    });
    const other = failedWith(await run({ fetch: routed(goodGet, () => answer(200, { 'access-control-allow-origin': 'https://other.example.com' })) }));
    expect(other.code).toBe('cors_missing');
    const none = failedWith(await run({ fetch: routed(goodGet, () => answer(200)) }));
    expect(none.code).toBe('cors_missing');
  });

  it('cors_missing: names the failing origin among several', async () => {
    const result = failedWith(await run({ fetch: routed(goodGet, () => answer(200, { 'access-control-allow-origin': ORIGIN })) }, [ORIGIN, 'https://share.example.com']));
    expect(result.reason).toContain('https://share.example.com');
  });

  it.each([['binary/octet-stream'], ['application/octet-stream'], ['']])('content_type_wrong: %j', async (type) => {
    const headers: Record<string, string> = { 'content-range': 'bytes 0-0/100' };
    if (type) headers['content-type'] = type;
    const result = failedWith(await run({ fetch: routed(() => answer(206, headers)) }));
    expect(result).toEqual({
      ok: false, failed: 'content_type', code: 'content_type_wrong', passed: ['credentials', 'list', 'get_object', 'signed_link', 'cors'],
      reason: 'The object is served with a missing or generic Content-Type instead of a media type.',
    });
  });

  it.each([
    ['status 200 (Range ignored)', () => answer(200, { 'content-type': 'video/mp4' })],
    ['206 without Content-Range', () => answer(206, { 'content-type': 'video/mp4' })],
  ])('range_unsupported: %s', async (_name, get) => {
    const result = failedWith(await run({ fetch: routed(get) }));
    expect(result).toEqual({
      ok: false, failed: 'range', code: 'range_unsupported', passed: ['credentials', 'list', 'get_object', 'signed_link', 'cors', 'content_type'],
      reason: 'A range request did not return 206 with a Content-Range header.',
    });
  });

  it('stops at the first failure: later checks do not run', async () => {
    const fetchSpy = vi.fn(routed());
    await run({ readRange: denied, fetch: fetchSpy });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('runConnectionCheck: safety', () => {
  it('refuses to fetch a URL that is not an https amazonaws.com address', async () => {
    for (const url of ['http://example-bucket.s3.amazonaws.com/a', 'https://evil.example.com/a', 'https://amazonaws.com.evil.example/a', 'not a url']) {
      const fetchSpy = vi.fn(routed());
      const result = failedWith(await run({ presignGet: async () => url, fetch: fetchSpy }));
      expect(result.code).toBe('link_blocked');
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  });

  it('assertAwsUrl accepts a regional S3 URL and throws a clean error otherwise', () => {
    expect(() => assertAwsUrl(SIGNED)).not.toThrow();
    try {
      assertAwsUrl('https://evil.example.com/a?X-Amz-Signature=s');
      expect.unreachable();
    } catch (error) {
      expectClean(error);
      expect(error.code).toBe('unsafe_url');
    }
  });

  it('bounds every request it makes and follows no redirect', async () => {
    const seen: RequestInit[] = [];
    const result = await run({
      fetch: async (url, init) => {
        seen.push(init);
        return routed()(url, init);
      },
    });
    expect(result.ok).toBe(true);
    expect(seen.map((init) => init.method)).toEqual(['GET', 'OPTIONS']);
    for (const init of seen) {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.redirect).toBe('manual');
    }
  });

  it('rejects an origin that is not a bare origin', async () => {
    await expect(run({}, ['https://app.example.com/path'])).rejects.toMatchObject({ code: 'invalid_options' });
  });

  it('no reason mentions a signed URL, a secret or the external id (an origin may be named)', async () => {
    const reasons: string[] = [];
    const cases: Overrides[] = [
      { credentials: () => Promise.reject(new ConnectorError('source_refused')) },
      { list: denied },
      { readRange: denied },
      { fetch: routed(() => answer(403)) },
      { fetch: routed(goodGet, () => answer(403)) },
    ];
    for (const over of cases) reasons.push(failedWith(await run(over)).reason);
    for (const reason of reasons) {
      for (const bad of ['amazonaws', 'X-Amz', SECRET, EXTERNAL_ID, '?']) expect(reason).not.toContain(bad);
    }
  });
});

describe('runConnectionCheck: Google Cloud Storage', () => {
  const GCS_SIGNED = 'https://storage.googleapis.com/example_renders/exports/2026/a.mp4?X-Goog-Signature=abc';
  const gcsConn = { provider: 'gcs' as const, id: 'conn-gcs', bucket: 'example_renders', prefix: 'exports/2026', externalId: EXTERNAL_ID };

  function runGcs(over: { readerToken?: () => Promise<string>; verifyOwnership?: () => Promise<void>; presignGet?: () => Promise<string>; list?: () => Promise<{ objects: ListedObject[] }> } = {}) {
    const fetchMock = vi.fn(routed());
    const result = runConnectionCheck(
      {
        source: null,
        gcs: { readerToken: over.readerToken ?? (async () => 'reader-token'), verifyOwnership: over.verifyOwnership ?? (async () => undefined) },
        connector: { list: over.list ?? (async () => ({ objects: [obj('exports/2026/a.mp4')] })), readRange: async () => new Uint8Array(10), presignGet: over.presignGet ?? (async () => GCS_SIGNED) },
        fetch: fetchMock as unknown as typeof fetch,
      },
      gcsConn,
      { origins: [ORIGIN] },
    );
    return { result, fetchMock };
  }

  it('checks the marker right after the credentials, then the same steps as S3', async () => {
    expect(await runGcs().result).toEqual({ ok: true, sampleKey: 'exports/2026/a.mp4', passed: ['credentials', 'ownership', 'list', 'get_object', 'signed_link', 'cors', 'content_type', 'range'], skipped: [] });
  });

  it('ownership_missing: the folder lacks the connection\'s marker, and nothing else is tried', async () => {
    const { result, fetchMock } = runGcs({ verifyOwnership: () => Promise.reject(new ConnectorError('source_refused', { detail: 'NoOwnershipMarker' })) });
    expect(failedWith(await result)).toEqual({
      ok: false, failed: 'ownership', code: 'ownership_missing', passed: ['credentials'],
      reason: "The connection's marker file is not in its folder, so nothing ties the bucket to this connection.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('get_denied at the marker: our reader may not read the bucket at all', async () => {
    expect(failedWith(await runGcs({ verifyOwnership: denied }).result)).toMatchObject({ failed: 'ownership', code: 'get_denied' });
    expect(failedWith(await runGcs({ verifyOwnership: () => Promise.reject(new ConnectorError('upstream_failed')) }).result)).toMatchObject({ failed: 'ownership', code: 'upstream_failed' });
  });

  it('credentials_unavailable without a reader token; not_configured with no reader at all', async () => {
    expect(failedWith(await runGcs({ readerToken: () => Promise.reject(new ConnectorError('credentials_failed')) }).result)).toMatchObject({ failed: 'credentials', code: 'credentials_unavailable', passed: [] });
    const none = await runConnectionCheck({ source: null, gcs: null, connector: { list: async () => ({ objects: [] }), readRange: async () => new Uint8Array(), presignGet: async () => GCS_SIGNED }, fetch: vi.fn() as unknown as typeof fetch }, gcsConn, { origins: [] });
    expect(none).toMatchObject({ ok: false, failed: 'credentials', code: 'not_configured' });
  });

  it('names Google\'s permission when listing is denied', async () => {
    expect(failedWith(await runGcs({ list: denied }).result).reason).toContain('storage.objects.list');
  });

  it('fetches a link only on storage.googleapis.com, and an S3 link only on amazonaws.com', async () => {
    for (const url of [SIGNED, 'https://storage.googleapis.com.evil.example/a', 'http://storage.googleapis.com/a', 'https://storage.googleapis.com:8443/a', 'https://evil.storage.googleapis.com/a']) {
      const { result, fetchMock } = runGcs({ presignGet: async () => url });
      expect(failedWith(await result).code).toBe('link_blocked');
      expect(fetchMock).not.toHaveBeenCalled();
    }
    expect(() => assertStorageUrl(GCS_SIGNED, 'gcs')).not.toThrow();
    expect(() => assertStorageUrl(GCS_SIGNED, 's3')).toThrow(ConnectorError);
  });
});

