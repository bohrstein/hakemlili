/**
 * The tasks a study makes from its slice (docs/product/studies.md, "Task generation"). The database does the same in
 * `private.study_plan` (0006_studies.sql); a test publishes studies and compares the tasks to these, slot by slot.
 *
 * - **single:** one task per item.
 * - **pair:** items meet inside their case. With `compare: [x, y]` a case gives one task, x's item in slot a and y's in
 *   slot b. With `all_pairs` it gives one task for every two of its variants, the smaller variant (byte order) in slot a.
 *   What cannot take part is counted, never dropped silently: an item without a case (`noCase`), an item whose variant
 *   is not compared or missing (`otherVariant`), a case with more than one item of a variant that would meet
 *   (`ambiguous`, checked first), a case left with fewer than two variants (`missingPartner`).
 * - **set:** with `compare: [v1 ... vN]` a case gives one task of its N items, v1's in slot a, v2's in slot b and so on.
 *   A case without all N is `missingPartner`; the rest is counted as for a pair.
 * - **reference:** every item of a task must have an input with the pinned role; a task without it is counted
 *   (`noReference`) and not made.
 * - **order:** by `md5(seed:key)`, then by the key, then by slot a's id, all in byte order. The key is the slot items'
 *   ids joined by a line break. `seq` counts from 1.
 */
import type { Layout } from '../forms/schema';
import { compareBytes, md5Hex } from '../slices/md5';
import type { Pairing } from './spec';

/** An item as the planner reads it: an item of the study's slice. */
export type StudyItem = { id: string; case: string | null; variant: string | null; inputRoles: readonly string[]; fields: Record<string, unknown> };

/** A task: its place, its key, and its items' ids in slot order (a, then b, and on for a set). */
export type PlannedTask = { seq: number; key: string; items: string[] };

export type TaskReport = { noCase: number; otherVariant: number; missingPartner: number; ambiguous: number; noReference: number };

export type TaskPlan = { tasks: PlannedTask[]; report: TaskReport };

export type PlanOptions = { layout: Layout; referenceRole?: string; pairing?: Pairing; seed: string };

/** Joins a pair's ids into its key: an id hardly ever holds a line break, and the key stays readable in a log. */
export const KEY_SEPARATOR = '\n';

export function planTasks(items: readonly StudyItem[], options: PlanOptions): TaskPlan {
  const report: TaskReport = { noCase: 0, otherVariant: 0, missingPartner: 0, ambiguous: 0, noReference: 0 };
  const candidates: StudyItem[][] = [];

  if (options.layout === 'single') {
    for (const item of items) candidates.push([item]);
  } else {
    const compare = options.pairing && 'compare' in options.pairing ? options.pairing.compare : null;
    const cases = new Map<string, StudyItem[]>();
    for (const item of items) {
      if (item.case === null) report.noCase += 1;
      else if (item.variant === null || (compare && !compare.includes(item.variant))) report.otherVariant += 1;
      else cases.set(item.case, [...(cases.get(item.case) ?? []), item]);
    }
    for (const members of cases.values()) {
      const byVariant = new Map<string, StudyItem[]>();
      for (const item of members) byVariant.set(item.variant as string, [...(byVariant.get(item.variant as string) ?? []), item]);
      if ([...byVariant.values()].some((list) => list.length > 1)) report.ambiguous += 1;
      // A set needs every variant it shows; a pair its two.
      else if (byVariant.size < (options.layout === 'set' && compare ? compare.length : 2)) report.missingPartner += 1;
      else if (compare) candidates.push(compare.map((variant) => byVariant.get(variant)?.[0] as StudyItem));
      else {
        const variants = [...byVariant.keys()].sort(compareBytes);
        for (let i = 0; i < variants.length; i += 1)
          for (let j = i + 1; j < variants.length; j += 1) candidates.push([byVariant.get(variants[i] as string)?.[0] as StudyItem, byVariant.get(variants[j] as string)?.[0] as StudyItem]);
      }
    }
  }

  const role = options.referenceRole;
  const kept = candidates.filter((slots) => {
    const ok = role === undefined || slots.every((item) => item.inputRoles.includes(role));
    if (!ok) report.noReference += 1;
    return ok;
  });

  const ranked = kept
    .map((slots) => {
      const ids = slots.map((item) => item.id);
      const key = ids.join(KEY_SEPARATOR);
      return { key, ids, rank: md5Hex(`${options.seed}:${key}`) };
    })
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : compareBytes(a.key, b.key) || compareBytes(a.ids[0] as string, b.ids[0] as string)));
  return { tasks: ranked.map((task, index) => ({ seq: index + 1, key: task.key, items: task.ids })), report };
}
