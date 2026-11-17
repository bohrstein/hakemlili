/**
 * A study's groups: its tasks dealt into fixed packs a reviewer takes whole (docs/product/studies.md, "Groups"). The
 * Review Desk dealer (`dealGroups`) with md5 and byte order, so the database (`console_study_publish`) can deal the same
 * tasks the same way; a test compares the two.
 *
 * - Every task is dealt, into `ceil(tasks / size)` groups that differ in size by one at most.
 * - A card is a task's key; the balance values are slot a's fields, a text as it is, a number or a true/false as its
 *   text, anything else (a list, nothing) as empty.
 * - The seed is `grouping.seed`, or the study's seed.
 */
import { dealGroups } from '../dealing';
import { compareBytes, md5Hash } from '../slices/md5';
import type { Grouping } from './spec';
import type { PlannedTask, StudyItem } from './tasks';

export type GroupedTask = { group: number; position: number; seq: number };

/** A field's value as the deal orders it. The database reads the same with `->>` for these three JSON types. */
export function balanceValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function planGroups(tasks: readonly PlannedTask[], items: readonly StudyItem[], grouping: Grouping, studySeed: string): GroupedTask[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const seqOf = new Map(tasks.map((task) => [task.key, task.seq]));
  const balanceBy = grouping.balance_by ?? [];
  const cards = tasks.map((task) => {
    const first = byId.get(task.items[0] as string);
    return { id: task.key, fields: Object.fromEntries(balanceBy.map((key) => [key, balanceValue(first?.fields[key])])) };
  });
  return dealGroups(cards, { seed: grouping.seed ?? studySeed, hash: md5Hash, size: grouping.size, balanceBy, compare: compareBytes }).map((dealt) => ({
    group: dealt.group,
    position: dealt.position,
    seq: seqOf.get(dealt.id) as number,
  }));
}
