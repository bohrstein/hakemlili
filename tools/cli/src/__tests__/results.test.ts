import { insightRows, presetForm, type InsightQuery } from '@hakemli/core';
import { DbError, type RpcClient } from '@hakemli/db';
import { describe, expect, it, vi } from 'vitest';
import { ViewError, studyResults } from '../results';

const STUDY = 'a0000000-0000-4000-8000-0000000000aa';
const ORG = '7f3c2a10-0000-4000-8000-000000000001';

const binary = presetForm('binary', { locale: 'tr' });
const form = { ...binary, questions: [...binary.questions, presetForm('rating', { locale: 'tr' }).questions[0], presetForm('comment', { locale: 'tr' }).questions[0]] };
const study = {
  id: STUDY,
  org_id: ORG,
  slug: 'iyi-mi',
  name: 'İyi mi',
  status: 'published',
  dataset: { id: 'd0000000-0000-4000-8000-000000000001', slug: 'videos', name: 'Videos' },
  slice: null,
  form,
  spec: {},
  task_count: 4,
  group_count: null,
  created_at: '2026-11-16T10:00:00Z',
  published_at: '2026-11-16T10:00:00Z',
  closed_at: null,
};

const ROWS: Record<string, unknown[]> = {
  share: [{ group: {}, n: 4, counts: { good: 3, bad: 1 } }],
  distribution: [{ group: {}, n: 4, counts: { good: 3, bad: 1 } }],
  mean: [{ group: {}, n: 4, mean: 4, sd: 1, median: 4 }],
  agreement: [
    {
      group: {},
      n: 12,
      units: 6,
      coincidences: [
        { a: '3', b: '4', weight: 2 },
        { a: '4', b: '3', weight: 2 },
        { a: '5', b: '5', weight: 4 },
        { a: '1', b: '1', weight: 2 },
        { a: '1', b: '5', weight: 1 },
        { a: '5', b: '1', weight: 1 },
      ],
    },
  ],
};

function api({ record = study as unknown, refuse }: { record?: unknown; refuse?: (query: InsightQuery) => string | null } = {}) {
  const asked: InsightQuery[] = [];
  const rpc = vi.fn(async (fn: string, args?: Record<string, unknown>) => {
    if (fn === 'console_study') return { data: record, error: null };
    const query = args?.p_query as InsightQuery;
    asked.push(query);
    const state = refuse?.(query);
    if (state) return { data: null, error: { code: state } };
    return { data: { measure: query.measure, question: query.question, rows: ROWS[query.measure] ?? [] }, error: null };
  });
  return { client: { rpc } as RpcClient, asked, rpc };
}

describe('studyResults', () => {
  it('asks every measure the page shows but the answer list, and agreement where it applies', async () => {
    const { client, asked } = api();
    const results = await studyResults(client, STUDY);
    expect(asked.map((query) => `${query.question}:${query.measure}`)).toEqual(['verdict:share', 'verdict:distribution', 'verdict:agreement', 'quality:mean', 'quality:distribution', 'quality:agreement']);
    expect(asked.every((query) => query.by === undefined && query.study === STUDY)).toBe(true);
    expect(results.study).toEqual({ id: STUDY, name: 'İyi mi', status: 'published', layout: 'single', tasks: 4 });
    expect(results.by).toBeNull();
    expect(results.questions.map((question) => [question.key, question.type, Object.keys(question.measures)])).toEqual([
      ['verdict', 'choice', ['share', 'distribution', 'agreement']],
      ['quality', 'scale', ['mean', 'distribution', 'agreement']],
      // A text question has nothing but its list, which stays in the console.
      ['comment', 'text', []],
    ]);
  });

  it('gives core\'s numbers, seeded and measured as the results page does', async () => {
    const { client } = api();
    const [verdict, quality] = (await studyResults(client, STUDY)).questions;
    expect(verdict?.measures.share).toEqual(insightRows('share', ROWS.share as never, { seed: `${STUDY}:verdict`, metric: 'nominal' }));
    expect(quality?.measures.mean).toEqual(insightRows('mean', ROWS.mean as never, { seed: `${STUDY}:quality`, metric: 'interval' }));
    // A choice is compared as names, a score as numbers.
    expect(verdict?.measures.agreement).toEqual(insightRows('agreement', ROWS.agreement as never, { seed: `${STUDY}:verdict`, metric: 'nominal' }));
    expect(quality?.measures.agreement).toEqual(insightRows('agreement', ROWS.agreement as never, { seed: `${STUDY}:quality`, metric: 'interval' }));
    expect(quality?.measures.agreement).not.toEqual(insightRows('agreement', ROWS.agreement as never, { seed: `${STUDY}:quality`, metric: 'nominal' }));
  });

  it('seeds the ranking\'s bootstrap by study and question, as the page does', async () => {
    const pair = { ...study, form: presetForm('ab', { locale: 'tr' }) };
    const key = pair.form.questions[0]?.key ?? '';
    const raw = [
      {
        group: {},
        n: 30,
        pairs: [
          { a: 'model-a', b: 'model-b', a_wins: 7, b_wins: 3, ties: 0, both_bad: 0 },
          { a: 'model-a', b: 'model-c', a_wins: 4, b_wins: 6, ties: 0, both_bad: 0 },
          { a: 'model-b', b: 'model-c', a_wins: 5, b_wins: 5, ties: 0, both_bad: 0 },
        ],
      },
    ];
    const rpc = vi.fn(async (fn: string, args?: Record<string, unknown>) => {
      if (fn === 'console_study') return { data: pair, error: null };
      const query = args?.p_query as InsightQuery;
      return { data: { measure: query.measure, question: query.question, rows: query.measure === 'win_rate' ? raw : [] }, error: null };
    });
    const [question] = (await studyResults({ rpc } as RpcClient, STUDY)).questions;
    expect(question?.measures.win_rate).toEqual(insightRows('win_rate', raw as never, { seed: `${STUDY}:${key}`, metric: 'nominal' }));
    expect(question?.measures.win_rate).not.toEqual(insightRows('win_rate', raw as never, { seed: STUDY, metric: 'nominal' }));
  });

  it('breaks down by a field, a variant or an import', async () => {
    for (const by of ['field:family', 'variant', 'import'] as const) {
      const { client, asked } = api();
      expect((await studyResults(client, STUDY, { by })).by).toBe(by);
      expect(asked.every((query) => query.by?.[0] === by && query.by.length === 1)).toBe(true);
    }
  });

  it('never breaks down by reviewer, nor by a dimension that is not one, and asks nothing then', async () => {
    for (const by of ['reviewer', 'field:', 'family', 'variant;drop']) {
      const { client, rpc } = api();
      await expect(studyResults(client, STUDY, { by })).rejects.toBeInstanceOf(ViewError);
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('marks a measure the database will not answer for the view and goes on; any other refusal stops it', async () => {
    const { client } = api({ refuse: (query) => (query.measure === 'distribution' ? '22023' : null) });
    const [quality] = (await studyResults(client, STUDY, { by: 'variant' })).questions;
    expect(quality?.measures.distribution).toEqual({ error: 'invalid' });
    expect(Array.isArray(quality?.measures.share)).toBe(true);

    const { client: closed } = api({ refuse: () => '42501' });
    await expect(studyResults(closed, STUDY)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('says not found for a study the key cannot see', async () => {
    const { client } = api({ record: null });
    const refused = await studyResults(client, STUDY).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(DbError);
    expect((refused as DbError).code).toBe('not_found');
  });
});
