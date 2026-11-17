/**
 * Form-independent helpers for groups of tasks: counting the cells of a group, who holds it, where to go next.
 * A group's progress is a string with one character per position; `.` is a position not decided yet and any other
 * character is a decision. What the characters mean (+, -, s, m, x) belongs to the form, not to this module.
 */

/** The cell of a position with no decision yet. */
export const UNDECIDED = '.';

export interface CellCounts {
  total: number;
  decided: number;
  open: number;
  /** How many times each decision character occurs. */
  byCell: Record<string, number>;
}

export function countCells(cells: string): CellCounts {
  const byCell: Record<string, number> = {};
  let decided = 0;
  for (const c of cells) {
    if (c === UNDECIDED) continue;
    byCell[c] = (byCell[c] ?? 0) + 1;
    decided += 1;
  }
  const total = [...cells].length;
  return { total, decided, open: total - decided, byCell };
}

export interface CellTotals extends CellCounts {
  groups: number;
  /** Groups with every position decided. */
  finished: number;
}

/** Adds up many groups' cells. */
export function totalCells(groups: readonly { cells: string }[]): CellTotals {
  const totals: CellTotals = { total: 0, decided: 0, open: 0, byCell: {}, groups: groups.length, finished: 0 };
  for (const g of groups) {
    const c = countCells(g.cells);
    totals.total += c.total;
    totals.decided += c.decided;
    totals.open += c.open;
    for (const [cell, n] of Object.entries(c.byCell)) totals.byCell[cell] = (totals.byCell[cell] ?? 0) + n;
    if (c.total > 0 && c.open === 0) totals.finished += 1;
  }
  return totals;
}

/** First position (0-based) after `from` that is not decided, wrapping round; -1 when every one is. */
export function nextUndecided(cells: string, from: number): number {
  for (let k = 1; k <= cells.length; k++) {
    const i = (((from + k) % cells.length) + cells.length) % cells.length;
    if (cells[i] === UNDECIDED) return i;
  }
  return -1;
}

/** First position (0-based) at or after `from` that is not decided, wrapping round; -1 when every one is. */
export function firstOpen(cells: string, from = 0): number {
  return nextUndecided(cells, from - 1);
}

/** Group numbers in an address: plain positive integers, no leading zero, at most four digits. */
export function isGroupNumber(value: string): boolean {
  return /^[1-9]\d{0,3}$/.test(value);
}

/** How long ago something happened: "just now", "5 min ago", "3 h ago", "2 d ago". `now` is epoch milliseconds. */
export function ago(iso: string | null, now: number): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}

/* ---- Shared mode: a group has one owner at a time ---- */

export interface ClaimableGroup {
  number: number;
  cells: string;
  claimedBy: string | null;
  claimedAt: string | null;
}

export type GroupState = 'free' | 'mine' | 'taken' | 'done';

export function groupState(g: ClaimableGroup, me: string): GroupState {
  const c = countCells(g.cells);
  if (c.total > 0 && c.open === 0) return 'done';
  if (!g.claimedBy) return 'free';
  return g.claimedBy === me ? 'mine' : 'taken';
}

/** The group the user took and has not finished (the one taken first), or null. */
export function myOpenGroup(groups: readonly ClaimableGroup[], me: string): number | null {
  const open = groups
    .filter((g) => groupState(g, me) === 'mine')
    .sort((a, b) => (a.claimedAt ?? '').localeCompare(b.claimedAt ?? '') || a.number - b.number);
  return open[0]?.number ?? null;
}

/* ---- Independent mode: several people can work in the same group ---- */

export interface ProgressGroup {
  number: number;
  /** My cells, one character per position. */
  mine: string;
  myLastAt: string | null;
  /** The other people who have decided something in this group. */
  reviewers: readonly { id: string; decided: number }[];
}

export type ProgressState = 'todo' | 'started' | 'done';

export function progressState(g: ProgressGroup): ProgressState {
  const { decided, total } = countCells(g.mine);
  return decided === 0 ? 'todo' : decided >= total ? 'done' : 'started';
}

function othersIn(g: ProgressGroup, me: string) {
  return g.reviewers.filter((r) => r.id !== me && r.decided > 0);
}

export interface Target {
  group: number;
  kind: 'continue' | 'start';
}

/**
 * Where "carry on" should take the user: the group they touched last and have not finished; else the first group nobody
 * has started; else the first group they have not finished. Null when they have finished all of them.
 */
export function continueTarget(groups: readonly ProgressGroup[], me: string): Target | null {
  const started = groups
    .filter((g) => progressState(g) === 'started')
    .sort((a, b) => (b.myLastAt ?? '').localeCompare(a.myLastAt ?? '') || a.number - b.number);
  if (started.length) return { group: started[0].number, kind: 'continue' };
  const free = groups.find((g) => progressState(g) === 'todo' && othersIn(g, me).length === 0);
  if (free) return { group: free.number, kind: 'start' };
  const open = groups.find((g) => progressState(g) !== 'done');
  return open ? { group: open.number, kind: progressState(open) === 'started' ? 'continue' : 'start' } : null;
}

/** The group to suggest once `number` is done: the next one along that the user has not finished, free ones first. */
export function nextGroupAfter(groups: readonly ProgressGroup[], number: number, me: string): number | null {
  const at = groups.findIndex((g) => g.number === number);
  const after = [...groups.slice(at + 1), ...groups.slice(0, Math.max(at, 0))].filter((g) => progressState(g) !== 'done');
  const free = after.find((g) => progressState(g) === 'todo' && othersIn(g, me).length === 0);
  return (free ?? after[0])?.number ?? null;
}
