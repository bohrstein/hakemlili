import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { applyPlan, compareCounts, renderReport, serviceRpc, type Rpc } from '../apply';
import { insideRepository } from '../cli';
import type { ReadFile } from '../exports';
import { buildPlan, type Counts } from '../plan';

const plan = buildPlan([
  { kind: 'reviews', skipped: 0, rows: [{ item: 'v-1', reviewer: 'ayse@hubx.test', verdict: 1, focus: ['eller'], notes: '', failed: false, createdAt: 1, updatedAt: 1 }] },
  { kind: 'picks', skipped: 0, rows: [{ item: 'u-1', pick: 'no', by: 'mehmet@hubx.test', at: 2 }] },
] satisfies ReadFile[]);
const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const DATASET = 'd0000000-0000-4000-8000-000000000001';

/** The database as the tool sees it: writes a study, then counts what was written (or what `alter` says). */
function database(alter: (counts: Counts, slug: string) => Counts = (counts) => counts, fail?: string): Rpc & { calls: string[] } {
  const calls: string[] = [];
  const written = new Map<string, Counts>();
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push(fn);
    if (fn === 'ops_migrate_study') {
      const study = args.p_plan as { slug: string };
      if (study.slug === fail) throw new Error('ops_migrate_study: 404 P0002 1 items of the plan are not in the dataset');
      const found = plan.studies.find(({ plan: s }) => s.slug === study.slug);
      written.set(`id-${study.slug}`, alter(found?.expected as Counts, study.slug));
      return { study: `id-${study.slug}` };
    }
    return written.get(args.p_study as string);
  }) as unknown as Rpc & { calls: string[] };
  return Object.assign(rpc, { calls });
}

describe('applyPlan', () => {
  it('writes each study, reads its counts back and finds them equal', async () => {
    const db = database();
    const results = await applyPlan(plan, db, { org: ORG, dataset: DATASET });
    expect(db.calls).toEqual(['ops_migrate_study', 'ops_migrate_counts', 'ops_migrate_study', 'ops_migrate_counts']);
    expect(results.map((r) => [r.slug, r.differences, r.error])).toEqual([
      ['review-desk-incelemeler', [], null],
      ['review-desk-ugc-secimler', [], null],
    ]);
  });

  it('names every count that differs', async () => {
    const results = await applyPlan(plan, database((counts) => ({ ...counts, responses: counts.responses + 1, answers: { ...counts.answers, verdict: { good: 0, bad: 1 } } })), { org: ORG, dataset: DATASET });
    expect(results[0]?.differences).toEqual(['responses: 1 ≠ 2', 'answers.verdict.bad: 0 ≠ 1', 'answers.verdict.good: 1 ≠ 0']);
  });

  it('stops at the first study the database refuses', async () => {
    const results = await applyPlan(plan, database(undefined, 'review-desk-incelemeler'), { org: ORG, dataset: DATASET });
    expect(results).toHaveLength(1);
    expect(results[0]?.error).toMatch(/P0002/);
  });
});

describe('compareCounts', () => {
  it('is empty for equal counts, whatever order the keys come in', () => {
    const a: Counts = { tasks: 1, groups: 0, grouped: 0, responses: 1, answers: { q: { a: 1, b: 2 } } };
    expect(compareCounts(a, { ...a, answers: { q: { b: 2, a: 1 } } })).toEqual([]);
    expect(compareCounts(a, { ...a, answers: {} })).toEqual(['answers.q.a: 1 ≠ 0', 'answers.q.b: 2 ≠ 0']);
  });
});

describe('the report', () => {
  it('sets old beside new for every count, and holds no address', async () => {
    const results = await applyPlan(plan, database(), { org: ORG, dataset: DATASET });
    const report = renderReport(plan, results, new Date('2026-11-15T12:00:00Z'));
    expect(report).toContain('| responses | 1 | 1 | yes |');
    expect(report).toContain('| verdict: good | 1 | 1 | yes |');
    expect(report).toContain('Every count is equal.');
    expect(report).not.toContain('@hubx.test');
  });
});

describe('serviceRpc', () => {
  it('calls the function with the key, and keeps the key out of an error', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ code: '42501', message: 'permission denied' }), { status: 403 }));
    const rpc = serviceRpc('https://project.example/', 'secret-service-key', fetcher as unknown as typeof fetch);
    await expect(rpc('ops_migrate_counts', { p_study: 'x' })).rejects.toThrow('ops_migrate_counts: 403 42501 permission denied');
    await rpc('ops_migrate_counts', {}).catch((error: Error) => expect(error.message).not.toContain('secret'));
    expect(fetcher).toHaveBeenCalledWith('https://project.example/rest/v1/rpc/ops_migrate_counts', expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ apikey: 'secret-service-key' }) }));
  });
});

describe('insideRepository', () => {
  it('tells a path in the repository from one outside, also for a file not written yet', () => {
    expect(insideRepository(resolve(__dirname, 'plan.json'))).toBe(true);
    const outside = mkdtempSync(join(tmpdir(), 'hakemli-migrate-'));
    writeFileSync(join(outside, 'exports.json'), '[]');
    expect(insideRepository(join(outside, 'exports.json'))).toBe(false);
    expect(insideRepository(join(outside, 'plan.json'))).toBe(false);
  });
});
