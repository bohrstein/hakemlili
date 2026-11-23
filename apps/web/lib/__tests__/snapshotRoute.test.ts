import { randomBytes } from 'node:crypto';
import { REPORT_SLUG, createRateLimiter, parseSnapshot, presetForm, sealBinding, type InsightQuery, type RawInsightRow } from '@hakemli/core';
import { open } from '@hakemli/core/node';
import { DbError, type RawInsight, type ReportInput, type StudyRecord } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { freezeView, snapshotSlug, type SnapshotDeps } from '../snapshotRoute';

const KEY = randomBytes(32).toString('base64');
const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const STUDY = 'a0000000-0000-4000-8000-0000000000aa';
const NOW = Date.parse('2026-11-15T12:00:00Z');

const form = { ...presetForm('binary', { locale: 'tr' }), questions: [...presetForm('binary', { locale: 'tr' }).questions, presetForm('rating', { locale: 'tr' }).questions[0], presetForm('comment', { locale: 'tr' }).questions[0]] };
const study = (overrides: Partial<StudyRecord> = {}): StudyRecord =>
  ({ id: STUDY, orgId: ORG, slug: 'iyi-mi', name: 'İyi mi', status: 'published', dataset: { id: 'd0000000-0000-4000-8000-000000000001', slug: 'videos', name: 'Videos' }, slice: null, form, spec: {}, taskCount: 4, groupCount: null, createdAt: '', publishedAt: '', closedAt: null, ...overrides }) as StudyRecord;

function answer(query: InsightQuery): RawInsight {
  const rows = ((): RawInsightRow[] => {
    if (query.measure === 'share') return query.by ? [{ group: { 'field:family': 'ugc' }, n: 2, counts: { good: 2 } }] : [{ group: {}, n: 4, counts: { good: 3, bad: 1 } }];
    if (query.measure === 'mean') return [{ group: {}, n: 4, mean: 4, sd: 1 }];
    if (query.measure === 'distribution') return [{ group: {}, n: 4, counts: { '3': 2, '5': 2 } }];
    if (query.measure === 'agreement') return [{ group: {}, n: 4, units: 2, coincidences: [{ a: 'good', b: 'good', weight: 4 }] }];
    const entry = { task: 't', response: 'r', items: ['p-1'], variants: ['model-a'], outputs: [], value: 'gizli yorum', reviewer: 'ayse@example.com' };
    const group: Record<string, string> = query.by ? { 'field:family': 'ugc' } : {};
    return [{ group, n: 1, entries: [entry] }];
  })();
  return { measure: query.measure, question: query.question, rows, hidden: 0 };
}

function deps(overrides: Partial<SnapshotDeps> = {}): SnapshotDeps & { published: ReportInput[] } {
  const published: ReportInput[] = [];
  return {
    userId: async () => 'u-1',
    study: async () => study(),
    roleIn: async () => 'editor',
    fields: async () => [{ key: 'family', type: 'category', visibility: 'shown', confirmed: true, label: 'Aile', distinctCount: 2, isDimension: true }] as never,
    insight: vi.fn(async (query: InsightQuery) => answer(query)),
    publish: vi.fn(async (_org: string, input: ReportInput) => {
      published.push(input);
      return 'r0000000-0000-4000-8000-000000000001';
    }),
    vaultKey: KEY,
    limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    now: () => NOW,
    log: () => {},
    published,
    ...overrides,
  };
}

const view = { title: 'Kasım sonuçları', by: 'field:family', filters: { variant: ['model-a'] } };

describe('freezeView', () => {
  it('asks the database now for every question under the view and seals the counts as a snapshot of the study', async () => {
    const d = deps();
    const res = await freezeView(STUDY, view, d);
    expect(res.status).toBe(201);
    const [input] = d.published;
    expect(input).toMatchObject({ kind: 'snapshot', studyId: STUDY, title: 'Kasım sonuçları', connectionId: null, keys: [], scriptHashes: [] });
    expect(input?.slug).toBe(snapshotSlug('Kasım sonuçları', NOW));
    const asked = vi.mocked(d.insight).mock.calls.map(([query]) => `${query.question}:${query.measure}:${query.by?.join() ?? '-'}:${JSON.stringify(query.filters)}`);
    expect(asked).toEqual([
      'verdict:share:-:{"variant":["model-a"]}',
      'verdict:share:field:family:{"variant":["model-a"]}',
      'verdict:agreement:-:{"variant":["model-a"]}',
      'quality:mean:-:{"variant":["model-a"]}',
      'quality:mean:field:family:{"variant":["model-a"]}',
      'quality:distribution:-:{"variant":["model-a"]}',
      'quality:agreement:-:{"variant":["model-a"]}',
      'comment:list:-:{"variant":["model-a"]}',
      'comment:list:field:family:{"variant":["model-a"]}',
    ]);
    const snapshot = parseSnapshot(JSON.parse(open(input?.sealed ?? '', sealBinding(ORG, input?.slug ?? ''), KEY)));
    expect(snapshot).toMatchObject({ study: { id: STUDY, name: 'İyi mi', layout: 'single' }, view: { by: 'field:family', filters: { variant: ['model-a'] } }, dimensions: { 'field:family': 'Aile' }, frozenAt: '2026-11-15T12:00:00.000Z' });
    expect(snapshot?.questions.map((q) => [q.key, q.measure, q.overall?.n])).toEqual([['verdict', 'share', 4], ['quality', 'mean', 4], ['comment', 'list', 1]]);
    expect(snapshot?.questions[1]?.spread).toEqual({ group: {}, n: 4, counts: { '3': 2, '5': 2 } });
    // How much the reviewers agreed is frozen as its counts; a text has no agreement to freeze.
    expect(snapshot?.questions.map((q) => q.agreement ?? 'none')).toEqual([{ group: {}, n: 4, units: 2, coincidences: [{ a: 'good', b: 'good', weight: 4 }] }, { group: {}, n: 4, units: 2, coincidences: [{ a: 'good', b: 'good', weight: 4 }] }, 'none']);
  });

  it('freezes a ranking\'s places with its duels, and a best-worst\'s counts with nothing beside them', async () => {
    const ranking = presetForm('ranking', { locale: 'tr', size: 3 });
    const ends = presetForm('best_worst', { locale: 'tr', size: 3 }).questions[0];
    const places: RawInsightRow = { group: {}, n: 2, items: { m1: { '1': 2 }, m2: { '2': 2 }, m3: { '3': 2 } } };
    const duels: RawInsightRow = { group: {}, n: 2, pairs: [{ a: 'm1', b: 'm2', a_wins: 2, b_wins: 0, ties: 0, both_bad: 0 }] };
    const counts: RawInsightRow = { group: {}, n: 2, items: { m1: { best: 2 }, m3: { worst: 2 } } };
    const d = deps({
      study: async () => study({ form: { ...ranking, questions: [...ranking.questions, ends] } as never }),
      insight: vi.fn(async (query: InsightQuery) => ({ measure: query.measure, question: query.question, rows: [query.measure === 'rank' ? places : query.measure === 'win_rate' ? duels : counts], hidden: 0 })),
    });
    expect((await freezeView(STUDY, { title: 'Sıra', by: null, filters: {} }, d)).status).toBe(201);
    expect(vi.mocked(d.insight).mock.calls.map(([query]) => `${query.question}:${query.measure}`)).toEqual(['order:rank', 'order:win_rate', 'ends:best_worst']);
    const [input] = d.published;
    const snapshot = parseSnapshot(JSON.parse(open(input?.sealed ?? '', sealBinding(ORG, input?.slug ?? ''), KEY)));
    expect(snapshot?.questions.map((q) => [q.key, q.measure, q.overall, q.spread])).toEqual([
      ['order', 'rank', places, duels],
      ['ends', 'best_worst', counts, null],
    ]);
  });

  it('freezes a score per item\'s counts with its hidden reference, and nothing beside them', async () => {
    const mushra = presetForm('multi_ref', { locale: 'tr', size: 3 });
    const counts: RawInsightRow = { group: {}, n: 2, scores: { orig: { n: 2, mean: 95, sd: 7, median: 95 }, m1: { n: 2, mean: 50, sd: 14, median: 50 } }, reference: 'orig', against: { m1: { n: 2, mean: -45, sd: 7 } }, reference_high: 2 };
    const d = deps({
      study: async () => study({ form: mushra as never }),
      insight: vi.fn(async (query: InsightQuery) => ({ measure: query.measure, question: query.question, rows: [counts], hidden: 0 })),
    });
    expect((await freezeView(STUDY, { title: 'Ses', by: null, filters: {} }, d)).status).toBe(201);
    expect(vi.mocked(d.insight).mock.calls.map(([query]) => `${query.question}:${query.measure}`)).toEqual(['scores:scores', 'scores:agreement']);
    const [input] = d.published;
    const snapshot = parseSnapshot(JSON.parse(open(input?.sealed ?? '', sealBinding(ORG, input?.slug ?? ''), KEY)));
    expect(snapshot?.questions.map((q) => [q.key, q.type, q.measure, q.overall, q.spread])).toEqual([['scores', 'multi_slider', 'scores', counts, null]]);
    // The mock answers every measure with the same counts: not an agreement's, so none is kept.
    expect(snapshot?.questions[0]?.agreement).toBeNull();
  });

  it('keeps no answer and no reviewer of a list in the sealed document', async () => {
    const d = deps();
    await freezeView(STUDY, view, d);
    const document = open(d.published[0]?.sealed ?? '', sealBinding(ORG, d.published[0]?.slug ?? ''), KEY);
    expect(document).not.toContain('ayse@example.com');
    expect(document).not.toContain('gizli');
  });

  it('refuses a view by reviewer before asking anything', async () => {
    const d = deps();
    expect((await freezeView(STUDY, { ...view, by: 'reviewer' }, d)).status).toBe(400);
    expect((await freezeView(STUDY, { ...view, filters: { reviewer: ['ayse@example.com'] } }, d)).status).toBe(400);
    expect(await (await freezeView(STUDY, { ...view, by: 'reviewer' }, d)).json()).toMatchObject({ code: 'personal' });
    expect(d.insight).not.toHaveBeenCalled();
  });

  it('refuses without a session or the editor role, for a missing or draft study, and a pair by variant', async () => {
    const status = async (overrides: Partial<SnapshotDeps>, body: unknown = view, id = STUDY) => (await freezeView(id, body, deps(overrides))).status;
    expect(await status({ userId: async () => null })).toBe(401);
    expect(await status({ roleIn: async () => 'viewer' })).toBe(403);
    expect(await status({ study: async () => null })).toBe(404);
    expect(await status({ study: async () => study({ status: 'draft' }) })).toBe(409);
    const pair = study({ form: { ...presetForm('ab_tie', { locale: 'tr', layout: 'pair' }) } });
    expect(await status({ study: async () => pair }, { ...view, by: 'variant', filters: {} })).toBe(400);
    expect(await status({}, { ...view, title: '' })).toBe(400);
    expect(await status({}, { ...view, by: 'case' })).toBe(400);
    expect(await status({}, view, 'nope')).toBe(400);
    expect(await status({ vaultKey: '' })).toBe(503);
    const once = deps({ limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    expect((await freezeView(STUDY, view, once)).status).toBe(201);
    expect((await freezeView(STUDY, view, once)).status).toBe(429);
  });

  it('answers the database\'s refusals by kind', async () => {
    const failing = (code: ConstructorParameters<typeof DbError>[0]) => ({ insight: async () => Promise.reject(new DbError(code)) });
    expect((await freezeView(STUDY, view, deps(failing('forbidden')))).status).toBe(403);
    expect((await freezeView(STUDY, view, deps(failing('invalid')))).status).toBe(400);
    expect((await freezeView(STUDY, view, deps(failing('unavailable')))).status).toBe(503);
    expect((await freezeView(STUDY, view, deps({ publish: async () => Promise.reject(new DbError('invalid')) }))).status).toBe(400);
  });
});

describe('snapshotSlug', () => {
  it('makes a slug of the title and the moment, within the rules, different a millisecond later', () => {
    expect(snapshotSlug('Kasım sonuçları', NOW)).toMatch(REPORT_SLUG);
    expect(snapshotSlug('x'.repeat(80), NOW)).toMatch(REPORT_SLUG);
    expect(snapshotSlug('!!', NOW)).toMatch(REPORT_SLUG);
    expect(snapshotSlug('Kasım sonuçları', NOW + 1)).not.toBe(snapshotSlug('Kasım sonuçları', NOW));
  });
});
