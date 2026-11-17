import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { REPORT_LIMITS, createRateLimiter, sealBinding } from '@hakemli/core';
import { hashToken, open } from '@hakemli/core/node';
import { DbError, type ReportInput } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { createLink, publishUpload, type LinkDeps, type ReportDeps } from '../reportRoutes';

const KEY = randomBytes(32).toString('base64');
const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const CONNECTION = 'c0000000-0000-4000-8000-000000000001';
const REPORT = 'a0000000-0000-4000-8000-000000000001';
const PAGE = `<!doctype html><html><head><title>Kasım</title></head><body>
<script>const D = {"videos":{"a":{"key":"exports/b1/a.mp4"},"b":{"key":"elsewhere/b.mp4"}}};</script>
<script>render()</script></body></html>`;

function form(fields: Record<string, string>, html: string | Uint8Array | null = PAGE) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  if (html !== null) data.set('file', new Blob([new Uint8Array(typeof html === 'string' ? gzipSync(Buffer.from(html)) : html)]));
  return data;
}

function deps(overrides: Partial<ReportDeps> = {}): ReportDeps & { published: ReportInput[] } {
  const published: ReportInput[] = [];
  return {
    userId: async () => 'u-1',
    roleIn: async () => 'editor',
    connection: async () => ({ id: CONNECTION, provider: 's3', orgId: ORG, name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null, externalId: 'x', lastCheck: null, checkedAt: null, createdAt: '' }),
    publish: vi.fn(async (_org: string, input: ReportInput) => {
      published.push(input);
      return REPORT;
    }),
    vaultKey: KEY,
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => 0,
    log: () => {},
    published,
    ...overrides,
  };
}

describe('publishUpload', () => {
  it('seals the document for its organization and slug, with its scripts and the objects it names under the connection', async () => {
    const d = deps();
    const res = await publishUpload(form({ org: ORG, title: 'Kasım Değerlendirmesi', connection: CONNECTION }), d);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: REPORT, slug: 'kasim-degerlendirmesi', media: 1, scripts: 2, sizeBytes: Buffer.byteLength(PAGE) });
    const [input] = d.published;
    expect(input).toMatchObject({ slug: 'kasim-degerlendirmesi', title: 'Kasım Değerlendirmesi', connectionId: CONNECTION, keys: ['exports/b1/a.mp4'], sizeBytes: Buffer.byteLength(PAGE) });
    expect(input?.scriptHashes).toHaveLength(2);
    // Sealed, not in clear: it opens only with the key and the binding.
    expect(input?.sealed).not.toContain('render()');
    expect(open(input?.sealed ?? '', sealBinding(ORG, 'kasim-degerlendirmesi'), KEY)).toBe(PAGE);
    expect(() => open(input?.sealed ?? '', sealBinding(ORG, 'baska'), KEY)).toThrow();
  });

  it('takes the slug given, and publishes without media when no connection is chosen', async () => {
    const d = deps();
    const res = await publishUpload(form({ org: ORG, title: 'Kasım', slug: 'eval-kasim' }), d);
    expect(res.status).toBe(201);
    expect(d.published[0]).toMatchObject({ slug: 'eval-kasim', connectionId: null, keys: [] });
  });

  it('refuses before reading anything without a session or the editor role', async () => {
    expect((await publishUpload(form({ org: ORG, title: 'x' }), deps({ userId: async () => null }))).status).toBe(401);
    const viewer = deps({ roleIn: async () => 'viewer' });
    expect((await publishUpload(form({ org: ORG, title: 'Kasım' }), viewer)).status).toBe(403);
    expect((await publishUpload(form({ org: ORG, title: 'Kasım' }), deps({ roleIn: async () => null }))).status).toBe(403);
    expect(viewer.publish).not.toHaveBeenCalled();
  });

  it('refuses a form that breaks the rules, a file too large, and what is not an HTML document', async () => {
    const d = deps();
    const status = async (data: FormData | null) => (await publishUpload(data, d)).status;
    expect(await status(null)).toBe(400);
    expect(await status(form({ org: 'not-an-id', title: 'Kasım' }))).toBe(400);
    expect(await status(form({ org: ORG, title: '' }))).toBe(400);
    expect(await status(form({ org: ORG, title: 'x'.repeat(121) }))).toBe(400);
    expect(await status(form({ org: ORG, title: 'Kasım', slug: 'Bad Slug' }))).toBe(400);
    expect(await status(form({ org: ORG, title: 'Kasım', connection: 'nope' }))).toBe(400);
    expect(await status(form({ org: ORG, title: 'Kasım' }, null))).toBe(400);
    expect(await status(form({ org: ORG, title: 'Kasım' }, new Uint8Array(REPORT_LIMITS.uploadBytes + 1)))).toBe(413);
    expect(await status(form({ org: ORG, title: 'Kasım' }, Buffer.from('plain bytes, not gzip')))).toBe(400);
    expect(await status(form({ org: ORG, title: 'Kasım' }, 'just text'))).toBe(400);
    expect(await status(form({ org: ORG, title: 'Kasım' }, gzipSync(Buffer.from([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0xff, 0xfe]))))).toBe(400);
    // Small when packed, too large when unpacked.
    expect(await status(form({ org: ORG, title: 'Kasım' }, `<html>${' '.repeat(REPORT_LIMITS.bytes)}</html>`))).toBe(413);
    expect(d.publish).not.toHaveBeenCalled();
  });

  it('refuses a connection of another organization, and says so when the vault key is missing', async () => {
    const other = deps({ connection: async () => ({ ...(await deps().connection(CONNECTION))!, orgId: 'b0000000-0000-4000-8000-000000000002' }) });
    expect((await publishUpload(form({ org: ORG, title: 'Kasım', connection: CONNECTION }), other)).status).toBe(404);
    expect((await publishUpload(form({ org: ORG, title: 'Kasım', connection: CONNECTION }), deps({ connection: async () => null }))).status).toBe(404);
    const unset = deps({ vaultKey: '' });
    expect((await publishUpload(form({ org: ORG, title: 'Kasım' }), unset)).status).toBe(503);
    expect(unset.publish).not.toHaveBeenCalled();
  });

  it('answers the database\'s refusals by kind', async () => {
    const refusing = (code: ConstructorParameters<typeof DbError>[0]) => deps({ publish: async () => Promise.reject(new DbError(code)) });
    const status = async (code: ConstructorParameters<typeof DbError>[0]) => (await publishUpload(form({ org: ORG, title: 'Kasım' }), refusing(code))).status;
    expect(await status('forbidden')).toBe(403);
    expect(await status('invalid')).toBe(400);
    expect(await status('not_found')).toBe(404);
    expect(await status('unavailable')).toBe(503);
  });
});

function linkDeps(overrides: Partial<LinkDeps> = {}): LinkDeps {
  return {
    userId: async () => 'u-1',
    create: vi.fn(async () => ({ id: 'l0000000-0000-4000-8000-000000000001', expiresAt: '2026-12-15T12:00:00Z' })),
    shareOrigin: 'https://share.example',
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => 0,
    log: () => {},
    ...overrides,
  };
}

describe('createLink', () => {
  it('answers the address once, and sends the database only the secret\'s hash', async () => {
    const d = linkDeps();
    const res = await createLink(REPORT, { recipient: '  Ayşe, Pazarlama ', days: 30 }, d);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string; url: string; expiresAt: string };
    expect(body.url).toMatch(/^https:\/\/share\.example\/r\/[A-Za-z0-9_-]{43}$/);
    const token = body.url.split('/r/')[1] ?? '';
    expect(d.create).toHaveBeenCalledWith(REPORT, { tokenHash: hashToken(token), recipient: 'Ayşe, Pazarlama', days: 30 });
    expect(JSON.stringify(vi.mocked(d.create).mock.calls)).not.toContain(token);
    expect(body.expiresAt).toBe('2026-12-15T12:00:00Z');
  });

  it('makes a new secret every time', async () => {
    const d = linkDeps();
    const a = (await (await createLink(REPORT, { recipient: 'A', days: 1 }, d)).json()) as { url: string };
    const b = (await (await createLink(REPORT, { recipient: 'A', days: 1 }, d)).json()) as { url: string };
    expect(a.url).not.toBe(b.url);
  });

  it('refuses without a session, with a body that breaks the rules, or without a share origin', async () => {
    expect((await createLink(REPORT, { recipient: 'A', days: 30 }, linkDeps({ userId: async () => null }))).status).toBe(401);
    const d = linkDeps();
    for (const body of [null, {}, { recipient: '', days: 30 }, { recipient: 'A', days: 0 }, { recipient: 'A', days: 91 }, { recipient: 'A', days: 1.5 }, { recipient: 'x'.repeat(121), days: 3 }]) {
      expect((await createLink(REPORT, body, d)).status).toBe(400);
    }
    expect((await createLink('nope', { recipient: 'A', days: 30 }, d)).status).toBe(400);
    expect((await createLink(REPORT, { recipient: 'A', days: 30 }, linkDeps({ shareOrigin: '' }))).status).toBe(503);
    expect(d.create).not.toHaveBeenCalled();
  });

  it('answers the database\'s refusals by kind', async () => {
    const refusing = (code: ConstructorParameters<typeof DbError>[0]) => linkDeps({ create: async () => Promise.reject(new DbError(code)) });
    expect((await createLink(REPORT, { recipient: 'A', days: 30 }, refusing('forbidden'))).status).toBe(403);
    expect((await createLink(REPORT, { recipient: 'A', days: 30 }, refusing('invalid'))).status).toBe(400);
    expect((await createLink(REPORT, { recipient: 'A', days: 30 }, refusing('unavailable'))).status).toBe(503);
  });
});

describe('the budgets', () => {
  it('limit how many reports and links one person makes a minute', async () => {
    const reports = deps({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    expect((await publishUpload(form({ org: ORG, title: 'Kasım' }), reports)).status).toBe(201);
    const second = await publishUpload(form({ org: ORG, title: 'Kasım' }), reports);
    expect(second.status).toBe(429);
    expect(reports.published).toHaveLength(1);
    const links = linkDeps({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    expect((await createLink(REPORT, { recipient: 'A', days: 1 }, links)).status).toBe(201);
    expect((await createLink(REPORT, { recipient: 'A', days: 1 }, links)).status).toBe(429);
  });
});

