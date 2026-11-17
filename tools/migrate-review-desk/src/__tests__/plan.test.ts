import { validateAnswers } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import type { GroupRow, Pick, ReadFile, Review } from '../exports';
import { buildPlan, countPlan, latestReviews, tagsOf } from '../plan';

const at = (day: number, minute = 0) => Date.UTC(2026, 9, day, 9, minute);
const review = (over: Partial<Review>): Review => ({ item: 'v-1', reviewer: 'ayse@hubx.test', verdict: 1, focus: [], notes: '', failed: false, createdAt: at(1), updatedAt: at(1), ...over });
const reviews = (rows: Review[]): ReadFile => ({ kind: 'reviews', rows, skipped: 0 });
const groups = (rows: GroupRow[], letters = true): ReadFile => ({ kind: 'groups', rows, skipped: 0, letters });
const picks = (rows: Pick[]): ReadFile => ({ kind: 'picks', rows, skipped: 0 });

const FILES = [
  reviews([
    review({ item: 'v-1', verdict: 1, focus: ['Hands', 'hands ', 'Bad   physics'] }),
    review({ item: 'v-1', reviewer: 'mehmet@hubx.test', verdict: -1, notes: 'bulanık', createdAt: at(2), updatedAt: at(2, 5) }),
    review({ item: 'v-3', verdict: -1, createdAt: at(3), updatedAt: at(3) }),
    review({ item: 'v-5', verdict: null, notes: 'sonra bakılacak' }),
    review({ item: 'f-1', verdict: 1, failed: true, focus: ['marka'], createdAt: at(4), updatedAt: at(4) }),
    review({ item: 'f-1', reviewer: 'mehmet@hubx.test', verdict: -1, failed: true, createdAt: at(5), updatedAt: at(5) }),
    review({ item: 'f-2', reviewer: 'mehmet@hubx.test', verdict: 1, failed: true, createdAt: at(5, 1), updatedAt: at(5, 1) }),
  ]),
  groups([
    { group: 1, position: 2, item: 'v-1' },
    { group: 1, position: 1, item: 'v-3' },
    { group: 2, position: 1, item: 'v-2' },
  ]),
  picks([
    { item: 'u-1', pick: 'sure', by: 'ayse@hubx.test', at: at(6) },
    { item: 'u-2', pick: 'no', by: 'mehmet@hubx.test', at: at(6, 1) },
  ]),
];

describe('buildPlan', () => {
  it('makes the reviews study: its groups as dealt, every judged review as a response with tags and notes', () => {
    const plan = buildPlan(FILES);
    const study = plan.studies.find(({ plan: s }) => s.slug === 'review-desk-incelemeler');
    expect(study?.plan).toMatchObject({ name: 'Review Desk · incelemeler', mode: 'independent', responses_per_task: 2, items: ['v-3', 'v-1', 'v-2', 'v-5'], groups: [{ number: 1, items: ['v-3', 'v-1'] }, { number: 2, items: ['v-2'] }] });
    expect(study?.plan.responses).toEqual([
      { item: 'v-1', email: 'ayse@hubx.test', answers: { verdict: 'good', focus: ['hands', 'bad physics'] }, created_at: '2026-10-01T09:00:00.000Z', updated_at: '2026-10-01T09:00:00.000Z' },
      { item: 'v-1', email: 'mehmet@hubx.test', answers: { verdict: 'bad', notes: 'bulanık' }, created_at: '2026-10-02T09:00:00.000Z', updated_at: '2026-10-02T09:05:00.000Z' },
      { item: 'v-3', email: 'ayse@hubx.test', answers: { verdict: 'bad' }, created_at: '2026-10-03T09:00:00.000Z', updated_at: '2026-10-03T09:00:00.000Z' },
    ]);
    expect(study?.expected).toEqual({ tasks: 4, groups: 2, grouped: 3, responses: 3, answers: { verdict: { good: 1, bad: 2 }, focus: { hands: 1, 'bad physics': 1 }, notes: { text: 1 } } });
    // Every answer is one the desk would take.
    for (const response of study?.plan.responses ?? []) expect(validateAnswers(study?.plan.form as never, response.answers).ok).toBe(true);
  });

  it('makes the failures study and the picks study, and names everyone who must be a member', () => {
    const plan = buildPlan(FILES);
    const failures = plan.studies.find(({ plan: s }) => s.slug === 'review-desk-basarisizlar');
    expect(failures?.plan).toMatchObject({ items: ['f-1', 'f-2'], groups: null, responses_per_task: 2 });
    // ▲ in the old app was a justified refusal, ▼ an unjustified one.
    expect(failures?.plan.responses.map((r) => [r.item, r.email, r.answers.judgment])).toEqual([
      ['f-1', 'ayse@hubx.test', 'justified'],
      ['f-1', 'mehmet@hubx.test', 'unjustified'],
      ['f-2', 'mehmet@hubx.test', 'justified'],
    ]);
    expect(failures?.expected.answers).toEqual({ judgment: { justified: 2, unjustified: 1 }, focus: { marka: 1 } });
    const picksStudy = plan.studies.find(({ plan: s }) => s.slug === 'review-desk-ugc-secimler');
    expect(picksStudy?.plan).toMatchObject({ mode: 'shared', responses_per_task: 1, items: ['u-1', 'u-2'] });
    expect(picksStudy?.expected.answers).toEqual({ pick: { sure: 1, no: 1 } });
    expect(plan.reviewers).toEqual(['ayse@hubx.test', 'mehmet@hubx.test']);
    expect(plan.notes).toEqual({ 'reviews without a verdict, not migrated': 1 });
  });

  it('keeps the last save when two files repeat a review or a pick, and says so', () => {
    const plan = buildPlan([
      reviews([review({ updatedAt: at(1), verdict: 1 }), review({ updatedAt: at(2), verdict: -1 })]),
      picks([{ item: 'u-1', pick: 'maybe', by: 'a@hubx.test', at: at(1) }, { item: 'u-1', pick: 'sure', by: 'b@hubx.test', at: at(2) }]),
    ]);
    expect(plan.studies[0]?.plan.responses.map((r) => r.answers.verdict)).toEqual(['bad']);
    expect(plan.studies[1]?.plan.responses).toMatchObject([{ email: 'b@hubx.test', answers: { pick: 'sure' } }]);
    expect(plan.notes).toMatchObject({ 'reviews repeated across files': 1, 'picks repeated across files': 1 });
    expect(buildPlan(FILES, { prefix: 'deneme' }).studies.map(({ plan: s }) => s.slug)).toEqual(['deneme-incelemeler', 'deneme-basarisizlar', 'deneme-ugc-secimler']);
  });

  it('refuses exports that disagree with themselves or with what a study can hold', () => {
    expect(() => buildPlan([reviews([review({ item: 'f-1', failed: true })]), groups([{ group: 1, position: 1, item: 'f-1' }])])).toThrow(/failed attempt/);
    const crowd = Array.from({ length: 21 }, (_, i) => review({ reviewer: `r${i}@hubx.test` }));
    expect(() => buildPlan([reviews(crowd)])).toThrow(/at most 20/);
  });
});

describe('tagsOf and latestReviews', () => {
  it('tidies tags as the desk does, each once, cut to 60 characters', () => {
    expect(tagsOf(['Hands', 'hands', '  two   words ', ''])).toEqual({ tags: ['hands', 'two words'], cut: 0 });
    expect(tagsOf(['x'.repeat(61)])).toEqual({ tags: ['x'.repeat(60)], cut: 1 });
  });

  it('keeps one review per clip and reviewer', () => {
    expect(latestReviews([review({}), review({ reviewer: 'b@hubx.test' }), review({ updatedAt: at(9), notes: 'son' })])).toMatchObject({ repeated: 1, reviews: [{ notes: 'son' }, { reviewer: 'b@hubx.test' }] });
  });

  it('counts a plan the way the database will', () => {
    const study = buildPlan(FILES).studies[0]?.plan;
    if (!study) throw new Error('no study');
    expect(countPlan({ ...study, responses: [] })).toMatchObject({ responses: 0, answers: {} });
  });
});
