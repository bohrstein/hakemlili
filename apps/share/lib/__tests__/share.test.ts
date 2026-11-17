import { randomBytes } from 'node:crypto';
import { createRateLimiter, presetForm, sealBinding, snapshotQuestion, type ResultsSnapshot } from '@hakemli/core';
import { newToken, seal } from '@hakemli/core/node';
import type { OpenedReport, SharedConnection } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { mediaResponse, reportResponse, type ShareDeps } from '../share';

const KEY = randomBytes(32).toString('base64');
const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const PAGE = '<!DOCTYPE html><title>Report</title><script>run()</script>';
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const CLIP = 'exports/batch-1/clip-1.mp4';
const CONNECTION: SharedConnection = { id: 'c0000000-0000-4000-8000-000000000001', provider: 's3', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null, externalId: 'x' };

const opened = (overrides: Partial<OpenedReport> = {}): OpenedReport => ({
  orgId: ORG,
  slug: 'eval-1',
  kind: 'html',
  sealed: seal(PAGE, sealBinding(ORG, 'eval-1'), KEY),
  scriptHashes: [`sha256-${'A'.repeat(43)}=`],
  buckets: [{ provider: 's3', bucket: 'example-bucket', region: 'eu-central-1' }],
  ...overrides,
});

function deps(overrides: Partial<ShareDeps> = {}): ShareDeps & { logs: string[] } {
  const logs: string[] = [];
  return {
    open: vi.fn(async () => opened()),
    media: vi.fn(async () => CONNECTION),
    sign: vi.fn(async () => 'https://example-bucket.s3.eu-central-1.amazonaws.com/x?X-Amz-Signature=s'),
    vaultKey: KEY,
    self: 'https://share.example',
    locale: 'tr',
    limiter: createRateLimiter({ limit: 600, windowMs: 60_000 }),
    visitors: createRateLimiter({ limit: 1000, windowMs: 60_000 }),
    visitor: '203.0.113.7',
    now: () => 0,
    log: (event, fields) => logs.push(JSON.stringify({ event, ...fields })),
    logs,
    ...overrides,
  };
}

describe('parity: eval-share GET /r/[token]', () => {
  it('serves the report a live link opens, locked down', async () => {
    const d = deps();
    const token = newToken();
    const res = await reportResponse(token, BROWSER, d);
    expect(d.open).toHaveBeenCalledWith(token);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(PAGE);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain(`script-src 'sha256-${'A'.repeat(43)}='`);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("media-src 'self' https://share.example blob: https://example-bucket.s3.eu-central-1.amazonaws.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('sandbox allow-scripts');
  });

  it('answers an unknown, revoked or expired link like a malformed one, byte for byte, without the report', async () => {
    const d = deps({ open: vi.fn(async () => null) });
    const gone = await reportResponse(newToken(), BROWSER, d);
    const malformed = await reportResponse('not-a-token', BROWSER, d);
    expect(gone.status).toBe(404);
    expect(malformed.status).toBe(404);
    const [a, b] = [await gone.text(), await malformed.text()];
    expect(a).toBe(b);
    expect(a).not.toContain('Report');
    expect([...gone.headers.entries()]).toEqual([...malformed.headers.entries()]);
    // The malformed one never reached the database.
    expect(d.open).toHaveBeenCalledTimes(1);
  });

  it('gives a link preview a neutral page and does not count it as an opening', async () => {
    const d = deps();
    const res = await reportResponse(newToken(), 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', d);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Paylaşılan belge');
    expect(d.open).not.toHaveBeenCalled();
  });

  it('asks the visitor to try again when the database or the vault key fails, and logs no secret', async () => {
    const token = newToken();
    const failing = deps({ open: vi.fn(async () => Promise.reject(Object.assign(new Error('boom'), { code: 'unavailable' }))) });
    expect((await reportResponse(token, BROWSER, failing)).status).toBe(503);

    const wrongKey = deps({ vaultKey: randomBytes(32).toString('base64') });
    const res = await reportResponse(token, BROWSER, wrongKey);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('Report');
    // A report sealed for another organization or slug does not open either.
    expect((await reportResponse(token, BROWSER, deps({ open: vi.fn(async () => opened({ slug: 'eval-2' })) }))).status).toBe(503);
    for (const line of [...failing.logs, ...wrongKey.logs]) expect(line).not.toContain(token);
  });
});

describe('parity: eval-share GET /r/[token]/m/[...key]', () => {
  it('redirects to a short-lived link for an object of the report the link opens', async () => {
    const d = deps();
    const token = newToken();
    const res = await mediaResponse(token, CLIP.split('/'), d);
    expect(d.media).toHaveBeenCalledWith(token, CLIP);
    expect(d.sign).toHaveBeenCalledWith(CONNECTION, CLIP, 900);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://example-bucket.s3.eu-central-1.amazonaws.com/x?X-Amz-Signature=s');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
  });

  it('signs nothing the report does not show, nor for a dead or malformed link', async () => {
    const d = deps({ media: vi.fn(async () => null) });
    expect((await mediaResponse(newToken(), CLIP.split('/'), d)).status).toBe(404);
    expect((await mediaResponse('not-a-token', CLIP.split('/'), d)).status).toBe(404);
    expect(d.sign).not.toHaveBeenCalled();
  });

  it('refuses a key that is not a plain key before asking anyone', async () => {
    const d = deps();
    for (const parts of [['exports', '..', 'x.mp4'], ['https:', '', 'x'], ['exports', 'x%2e%2e', 'a.mp4'], []]) {
      expect((await mediaResponse(newToken(), parts, d)).status).toBe(400);
    }
    expect(d.media).not.toHaveBeenCalled();
    expect(d.sign).not.toHaveBeenCalled();
  });

  it('says try again when the database does not answer, nothing can sign, or the link cannot be signed', async () => {
    const token = newToken();
    const down = deps({ media: vi.fn(async () => Promise.reject(new Error('down'))) });
    expect((await mediaResponse(token, CLIP.split('/'), down)).status).toBe(503);
    expect(down.sign).not.toHaveBeenCalled();
    expect((await mediaResponse(token, CLIP.split('/'), deps({ sign: null }))).status).toBe(503);
    const refused = deps({ sign: vi.fn(async () => Promise.reject(Object.assign(new Error('Could not load credentials'), { code: 'credentials' }))) });
    expect((await mediaResponse(token, CLIP.split('/'), refused)).status).toBe(503);
    expect(refused.logs.join('\n')).toContain('credentials');
    expect(refused.logs.join('\n')).not.toContain(token);
  });
});

describe('the media route', () => {
  it('limits one link to its share of signatures a minute', async () => {
    const d = deps({ limiter: createRateLimiter({ limit: 2, windowMs: 60_000 }) });
    const token = newToken();
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await mediaResponse(token, CLIP.split('/'), d)).status);
    expect(statuses).toEqual([302, 302, 429]);
    // Another link is not held back by the first.
    expect((await mediaResponse(newToken(), CLIP.split('/'), d)).status).toBe(302);
  });
});

describe('the visitor budget', () => {
  it('stops one visitor guessing secrets, on both routes, and counts a visitor the platform does not name nowhere', async () => {
    const d = deps({ visitors: createRateLimiter({ limit: 2, windowMs: 60_000 }), open: vi.fn(async () => null) });
    expect((await reportResponse(newToken(), BROWSER, d)).status).toBe(404);
    expect((await reportResponse(newToken(), BROWSER, d)).status).toBe(404);
    const blocked = await reportResponse(newToken(), BROWSER, d);
    expect(blocked.status).toBe(503);
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect((await mediaResponse(newToken(), CLIP.split('/'), d)).status).toBe(429);
    expect(d.open).toHaveBeenCalledTimes(2);
    const unnamed = deps({ visitors: createRateLimiter({ limit: 1, windowMs: 60_000 }), visitor: null });
    for (let i = 0; i < 3; i += 1) expect((await reportResponse(newToken(), BROWSER, unnamed)).status).toBe(200);
  });
});

describe('a frozen snapshot behind a link', () => {
  const frozen: ResultsSnapshot = {
    version: 1,
    study: { id: '7f3c2a10-0000-4000-8000-0000000000aa', name: 'İyi mi', layout: 'single' },
    view: { by: null, filters: {} },
    dimensions: {},
    frozenAt: '2026-11-15T12:00:00.000Z',
    questions: [snapshotQuestion(presetForm('binary', { locale: 'tr' }).questions[0] as never, 'single', { overall: [{ group: {}, n: 8, counts: { good: 6, bad: 2 } }], breakdown: null, spread: null })],
  };
  const sealedSnapshot = (document: string) => opened({ kind: 'snapshot', sealed: seal(document, sealBinding(ORG, 'eval-1'), KEY), scriptHashes: [], buckets: [] });

  it('is drawn here from its counts, under a policy that runs no script', async () => {
    const res = await reportResponse(newToken(), BROWSER, deps({ open: vi.fn(async () => sealedSnapshot(JSON.stringify(frozen))) }));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('%75,0');
    expect(html).not.toMatch(/<script/i);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('script-src');
    expect(csp).toContain('sandbox');
  });

  it('asks the visitor to try again when the document is not a snapshot', async () => {
    const d = deps({ open: vi.fn(async () => sealedSnapshot('<html>not json</html>')) });
    expect((await reportResponse(newToken(), BROWSER, d)).status).toBe(503);
    expect((await reportResponse(newToken(), BROWSER, deps({ open: vi.fn(async () => sealedSnapshot(JSON.stringify({ ...frozen, version: 9 }))) }))).status).toBe(503);
    expect(d.logs.join('\n')).toContain('share.snapshot_unreadable');
  });
});

