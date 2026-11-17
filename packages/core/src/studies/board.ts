/**
 * A group's cells as the board draws them (docs/product/studies.md, "Groups"): one character per position, `.` while
 * undecided (`UNDECIDED` in groups.ts), else what the answer to the form's first question says. The database sends the
 * answers (`desk_board`: the reviewer's own in independent mode, the live decisions in shared mode); what they mean is
 * the form's, so it is read here.
 */
import { UNDECIDED } from '../groups';
import type { FormDefinition } from '../forms/schema';

/** A good answer, a bad one, one in between (a tie, the middle of a scale), and a decided one with no tone. */
export const CELL = { good: '+', bad: '-', neutral: '=', decided: 'o' } as const;

function cellOf(form: Pick<FormDefinition, 'questions' | 'layout'>, value: unknown): string {
  if (value === null || value === undefined) return UNDECIDED;
  const first = form.questions[0];
  if (first?.type === 'choice' && typeof value === 'string') {
    const tone = first.options.find((option) => option.key === value)?.tone;
    return tone ? CELL[tone] : CELL.decided;
  }
  // A pair's scale runs from "A much better" to "B much better": neither end is good or bad.
  if ((first?.type === 'scale' || first?.type === 'slider') && typeof value === 'number' && form.layout === 'single') {
    // The lower third is bad, the upper third good: 1-2, 3, 4-5 on five points; 1-3, 4, 5-7 on seven; 0-33, 34-66,
    // 67-100 on a slider.
    const third = Math.ceil((first.max - first.min + 1) / 3);
    return value < first.min + third ? CELL.bad : value > first.max - third ? CELL.good : CELL.neutral;
  }
  return CELL.decided;
}

/** The cells string of a group: one character per position. */
export function boardCells(form: Pick<FormDefinition, 'questions' | 'layout'>, cells: readonly unknown[]): string {
  return cells.map((value) => cellOf(form, value)).join('');
}
