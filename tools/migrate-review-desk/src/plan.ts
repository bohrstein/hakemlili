/**
 * From the old exports to one plan per study (docs/engineering/porting.md, "Data mapping"):
 *
 * - reviews of generated clips: a `binary` study with free tags (the old focus points) and notes, independent mode, the
 *   old A-Z groups as groups 1-26;
 * - reviews of failed attempts: a `classify` study, justified or unjustified, with the same tags and notes;
 * - UGC picks: a `classify` study (sure, maybe, no) in shared mode, with the UGC groups when they are exported.
 *
 * A review without a verdict was not judged yet in the old app either and is not migrated; the report says how many.
 * The counts the database must show afterwards are taken twice: from the plan's responses, and straight from the
 * exported rows; the two must agree before anything is written.
 */
import { normalizeTag, resolveForm, validateAnswers, type Answers, type FormDefinition } from '@hakemli/core';
import type { GroupRow, Pick, ReadFile, Review } from './exports';

export const TAG_LENGTH = 60;
export const NOTES_LENGTH = 10_000;

export type PlannedResponse = { item: string; email: string; answers: Answers; created_at: string; updated_at: string };
export type StudyPlan = {
  slug: string;
  name: string;
  language: 'tr';
  form: FormDefinition;
  mode: 'independent' | 'shared';
  responses_per_task: number;
  items: string[];
  groups: { number: number; items: string[] }[] | null;
  responses: PlannedResponse[];
};
/** The shape `ops_migrate_counts` answers in. */
export type Counts = { tasks: number; groups: number; grouped: number; responses: number; answers: Record<string, Record<string, number>> };
export type MigrationPlan = {
  version: 1;
  studies: { plan: StudyPlan; expected: Counts }[];
  /** Everyone who must be a member of the organization before the plan is applied. */
  reviewers: string[];
  /** What was left out or changed, as counts. */
  notes: Record<string, number>;
};

const COMPANIONS = [
  { type: 'multi', key: 'focus', label: 'Odak noktaları', options: [], allowCustom: true },
  { type: 'text', key: 'notes', label: 'Notlar', maxLength: NOTES_LENGTH },
];

function form(input: unknown): FormDefinition {
  const resolved = resolveForm(input, { locale: 'tr' });
  if (!resolved.ok) throw new Error(`a migration form does not resolve: ${JSON.stringify(resolved.problems)}`);
  return resolved.form;
}

export const FORMS = {
  reviews: () => form({ preset: 'binary', questions: [{}, ...COMPANIONS] }),
  failures: () =>
    form({
      preset: 'classify',
      questions: [
        {
          key: 'judgment',
          label: 'Ret haklı mı?',
          options: [
            { key: 'justified', label: 'Haklı', tone: 'good' },
            { key: 'unjustified', label: 'Haksız (yanlış ret)', tone: 'bad' },
          ],
        },
        ...COMPANIONS,
      ],
    }),
  picks: () =>
    form({
      preset: 'classify',
      questions: [
        {
          key: 'pick',
          label: 'UGC seçimi',
          options: [
            { key: 'sure', label: 'Kesin', tone: 'good' },
            { key: 'maybe', label: 'Belki', tone: 'neutral' },
            { key: 'no', label: 'Hayır', tone: 'bad' },
          ],
        },
      ],
    }),
};

const iso = (millis: number) => new Date(millis).toISOString();
const byBytes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One review per clip and reviewer: the last saved, when two files repeat one. */
export function latestReviews(reviews: readonly Review[]): { reviews: Review[]; repeated: number } {
  const kept = new Map<string, Review>();
  for (const review of reviews) {
    const key = `${review.item}\u0000${review.reviewer}`;
    const seen = kept.get(key);
    if (!seen || review.updatedAt > seen.updatedAt) kept.set(key, review);
  }
  return { reviews: [...kept.values()], repeated: reviews.length - kept.size };
}

/** A review's tags as the desk keeps them: tidied, at most 60 characters, each once. */
export function tagsOf(focus: readonly string[]): { tags: string[]; cut: number } {
  const tags: string[] = [];
  let cut = 0;
  for (const raw of focus) {
    const tidy = raw.trim().replace(/\s+/g, ' ');
    if (tidy.length > TAG_LENGTH) cut += 1;
    const tag = normalizeTag(tidy.slice(0, TAG_LENGTH));
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return { tags, cut };
}

function reviewAnswers(review: Review, verdictKey: string, verdict: string, notes: Record<string, number>): Answers {
  const answers: Answers = { [verdictKey]: verdict };
  const { tags, cut } = tagsOf(review.focus);
  if (cut > 0) notes['tags cut to 60 characters'] = (notes['tags cut to 60 characters'] ?? 0) + cut;
  if (tags.length > 0) answers.focus = tags;
  if (review.notes.trim() !== '') {
    if (review.notes.length > NOTES_LENGTH) notes['notes cut to 10,000 characters'] = (notes['notes cut to 10,000 characters'] ?? 0) + 1;
    answers.notes = review.notes.slice(0, NOTES_LENGTH);
  }
  return answers;
}

/** What the database must show for a plan, counted from its own responses. */
export function countPlan(plan: StudyPlan): Counts {
  const answers: Record<string, Record<string, number>> = {};
  const add = (question: string, value: string) => {
    answers[question] ??= {};
    (answers[question] as Record<string, number>)[value] = ((answers[question] as Record<string, number>)[value] ?? 0) + 1;
  };
  for (const { answers: given } of plan.responses) {
    for (const [question, value] of Object.entries(given)) {
      const type = plan.form.questions.find((q) => q.key === question)?.type;
      if (type === 'text') add(question, 'text');
      else if (Array.isArray(value)) for (const entry of value) add(question, entry);
      else add(question, String(value));
    }
  }
  return {
    tasks: plan.items.length,
    groups: plan.groups?.length ?? 0,
    grouped: plan.groups?.reduce((sum, group) => sum + group.items.length, 0) ?? 0,
    responses: plan.responses.length,
    answers,
  };
}

/** The same counts, straight from the exported rows, as the old app would count them. */
export function countOld(rows: { reviews: readonly Review[]; failed: boolean } | { picks: readonly Pick[] }, groups: readonly GroupRow[], items: number): Counts {
  const answers: Record<string, Record<string, number>> = {};
  const add = (question: string, value: string, by = 1) => {
    if (by === 0) return;
    answers[question] ??= {};
    (answers[question] as Record<string, number>)[value] = ((answers[question] as Record<string, number>)[value] ?? 0) + by;
  };
  let responses: number;
  if ('picks' in rows) {
    for (const pick of rows.picks) add('pick', pick.pick);
    responses = rows.picks.length;
  } else {
    const judged = rows.reviews.filter((review) => review.verdict !== null);
    responses = judged.length;
    const [key, good, bad] = rows.failed ? ['judgment', 'justified', 'unjustified'] : ['verdict', 'good', 'bad'];
    add(key, good, judged.filter((review) => review.verdict === 1).length);
    add(key, bad, judged.filter((review) => review.verdict === -1).length);
    for (const review of judged) for (const tag of tagsOf(review.focus).tags) add('focus', tag);
    add('notes', 'text', judged.filter((review) => review.notes.trim() !== '').length);
  }
  return { tasks: items, groups: new Set(groups.map((row) => row.group)).size, grouped: groups.length, responses, answers };
}

function groupsOf(rows: readonly GroupRow[]): { number: number; items: string[] }[] {
  const numbers = [...new Set(rows.map((row) => row.group))].sort((a, b) => a - b);
  return numbers.map((number) => ({ number, items: rows.filter((row) => row.group === number).sort((a, b) => a.position - b.position).map((row) => row.item) }));
}

function perTask(responses: readonly { item: string }[]): number {
  const counts = new Map<string, number>();
  for (const { item } of responses) counts.set(item, (counts.get(item) ?? 0) + 1);
  const most = Math.max(1, ...counts.values());
  if (most > 20) throw new Error(`one clip has ${most} reviews; a study takes at most 20 per task`);
  return most;
}

function check(plan: StudyPlan) {
  for (const response of plan.responses) {
    const result = validateAnswers(plan.form, response.answers);
    if (!result.ok) throw new Error(`${plan.slug}: the answers for ${response.item} break the form: ${JSON.stringify(result.problems)}`);
  }
}

function equal(a: Counts, b: Counts): boolean {
  const sorted = (counts: Counts) => JSON.stringify(counts, (_, value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => byBytes(x, y))) : value));
  return sorted(a) === sorted(b);
}

/** One plan per study the exports hold. Throws when the exports disagree with themselves. */
export function buildPlan(files: readonly ReadFile[], { prefix = 'review-desk' }: { prefix?: string } = {}): MigrationPlan {
  const notes: Record<string, number> = {};
  const raw = files.flatMap((file) => (file.kind === 'reviews' ? file.rows : []));
  const picks = files.flatMap((file) => (file.kind === 'picks' ? file.rows : []));
  const reviewGroups = files.flatMap((file) => (file.kind === 'groups' && file.letters ? file.rows : []));
  const pickGroups = files.flatMap((file) => (file.kind === 'groups' && !file.letters ? file.rows : []));
  for (const file of files) if (file.skipped > 0) notes[`${file.kind} rows unreadable`] = (notes[`${file.kind} rows unreadable`] ?? 0) + file.skipped;

  const { reviews, repeated } = latestReviews(raw);
  if (repeated > 0) notes['reviews repeated across files'] = repeated;
  const failedItems = new Set(reviews.filter((review) => review.failed).map((review) => review.item));
  const unjudged = reviews.filter((review) => review.verdict === null).length;
  if (unjudged > 0) notes['reviews without a verdict, not migrated'] = unjudged;
  if (reviewGroups.some((row) => failedItems.has(row.item))) throw new Error('a grouped clip is also a failed attempt: the old groups held finished clips only');

  const studies: MigrationPlan['studies'] = [];
  const add = (plan: StudyPlan, old: Counts) => {
    check(plan);
    const expected = countPlan(plan);
    if (!equal(expected, old)) throw new Error(`${plan.slug}: the plan's counts differ from the exports' (${JSON.stringify(expected)} against ${JSON.stringify(old)})`);
    studies.push({ plan, expected });
  };

  for (const failed of [false, true]) {
    const mine = reviews.filter((review) => failedItems.has(review.item) === failed);
    const groups = failed ? [] : reviewGroups;
    if (mine.length === 0 && groups.length === 0) continue;
    const grouped = groupsOf(groups);
    const inGroups = grouped.flatMap((group) => group.items);
    const items = [...inGroups, ...[...new Set(mine.map((review) => review.item))].filter((item) => !inGroups.includes(item)).sort(byBytes)];
    const judged = mine.filter((review) => review.verdict !== null).sort((a, b) => a.createdAt - b.createdAt || byBytes(a.item, b.item));
    const responses = judged.map((review) => ({
      item: review.item,
      email: review.reviewer,
      answers: failed
        ? reviewAnswers(review, 'judgment', review.verdict === 1 ? 'justified' : 'unjustified', notes)
        : reviewAnswers(review, 'verdict', review.verdict === 1 ? 'good' : 'bad', notes),
      created_at: iso(review.createdAt),
      updated_at: iso(review.updatedAt),
    }));
    const plan: StudyPlan = {
      slug: `${prefix}-${failed ? 'basarisizlar' : 'incelemeler'}`,
      name: failed ? 'Review Desk · başarısız denemeler' : 'Review Desk · incelemeler',
      language: 'tr',
      form: failed ? FORMS.failures() : FORMS.reviews(),
      mode: 'independent',
      responses_per_task: perTask(responses),
      items,
      groups: grouped.length > 0 ? grouped : null,
      responses,
    };
    add(plan, countOld({ reviews: mine, failed }, groups, items.length));
  }

  if (picks.length > 0 || pickGroups.length > 0) {
    const byItem = new Map<string, Pick>();
    for (const pick of picks) {
      const seen = byItem.get(pick.item);
      if (!seen || pick.at > seen.at) byItem.set(pick.item, pick);
    }
    if (byItem.size < picks.length) notes['picks repeated across files'] = picks.length - byItem.size;
    const latest = [...byItem.values()].sort((a, b) => a.at - b.at || byBytes(a.item, b.item));
    const grouped = groupsOf(pickGroups);
    const inGroups = grouped.flatMap((group) => group.items);
    const items = [...inGroups, ...latest.map((pick) => pick.item).filter((item) => !inGroups.includes(item)).sort(byBytes)];
    const plan: StudyPlan = {
      slug: `${prefix}-ugc-secimler`,
      name: 'Review Desk · UGC seçimleri',
      language: 'tr',
      form: FORMS.picks(),
      mode: 'shared',
      responses_per_task: 1,
      items,
      groups: grouped.length > 0 ? grouped : null,
      responses: latest.map((pick) => ({ item: pick.item, email: pick.by, answers: { pick: pick.pick }, created_at: iso(pick.at), updated_at: iso(pick.at) })),
    };
    add(plan, countOld({ picks: latest }, pickGroups, items.length));
  }

  const reviewers = [...new Set(studies.flatMap(({ plan }) => plan.responses.map((response) => response.email)))].sort(byBytes);
  return { version: 1, studies, reviewers, notes };
}
