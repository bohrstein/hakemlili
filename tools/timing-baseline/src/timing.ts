/**
 * Seconds per task from the times of consecutive decisions (docs/plan/implementation-plan.md, P0-11).
 *
 * The old Review Desk did not measure how long a clip took. What it kept is when each decision was saved, so the time
 * of a task is read as the gap between one person's decision and their previous one. A gap longer than the break
 * threshold is a pause, not a task: it ends a session and is left out. The first decision of a session has no gap.
 */
import type { Decision, OldForm, ReviewWork } from './exports';

export type Gap = { person: number; seconds: number; work: ReviewWork | null; clip: Decision['clip'] };

export type Summary = {
  gaps: number;
  people: number;
  sessions: number;
  median: number;
  p25: number;
  p75: number;
  /** The median of each person's own median: one fast or prolific reviewer cannot set it alone. */
  medianOfPeople: number;
};

/** Breaks are tried at these lengths; the first is the one reported, the others show how much the choice matters. */
export const BREAKS = [300, 120, 600] as const;
/** Fewer gaps than this are listed but not offered as a baseline (the live estimate waits for 30 responses too). */
export const ENOUGH = 30;

/** The `q` quantile of sorted numbers, interpolating between the two nearest (the usual "type 7"). */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * q;
  const below = Math.floor(position);
  const above = Math.ceil(position);
  const low = sorted[below] as number;
  const high = sorted[above] as number;
  return low + (high - low) * (position - below);
}

/** The same decision read twice (one file given twice, or two overlapping exports) counts once. */
export function uniqueDecisions(decisions: readonly Decision[]): Decision[] {
  const unique = new Map<string, Decision>();
  for (const decision of decisions) unique.set(`${decision.form}\u0000${decision.person}\u0000${decision.item}\u0000${decision.at}`, decision);
  return [...unique.values()];
}

/**
 * The gaps of one old form. Two decisions saved in the same instant say nothing about either and are skipped, but
 * keep the session going.
 */
export function gapsOf(decisions: readonly Decision[], breakSeconds: number): { gaps: Gap[]; sessions: number } {
  const byPerson = new Map<number, Decision[]>();
  for (const decision of decisions) {
    const list = byPerson.get(decision.person) ?? [];
    list.push(decision);
    byPerson.set(decision.person, list);
  }

  const gaps: Gap[] = [];
  let sessions = 0;
  for (const [person, list] of byPerson) {
    list.sort((a, b) => a.at - b.at || a.item.localeCompare(b.item));
    let counted = false;
    for (let i = 1; i < list.length; i += 1) {
      const seconds = ((list[i] as Decision).at - (list[i - 1] as Decision).at) / 1000;
      if (seconds > breakSeconds) {
        counted = false;
        continue;
      }
      if (seconds <= 0) continue;
      if (!counted) {
        sessions += 1;
        counted = true;
      }
      const current = list[i] as Decision;
      gaps.push({ person, seconds, work: current.work, clip: current.clip });
    }
  }
  return { gaps, sessions };
}

export function summarize(gaps: readonly Gap[], sessions: number): Summary | null {
  if (gaps.length === 0) return null;
  const seconds = gaps.map((gap) => gap.seconds).sort((a, b) => a - b);
  const perPerson = new Map<number, number[]>();
  for (const gap of gaps) {
    const list = perPerson.get(gap.person);
    if (list) list.push(gap.seconds);
    else perPerson.set(gap.person, [gap.seconds]);
  }
  const personMedians = [...perPerson.values()].map((list) => quantile(list.sort((a, b) => a - b), 0.5)).sort((a, b) => a - b);
  return {
    gaps: gaps.length,
    people: perPerson.size,
    sessions,
    median: quantile(seconds, 0.5),
    p25: quantile(seconds, 0.25),
    p75: quantile(seconds, 0.75),
    medianOfPeople: quantile(personMedians, 0.5),
  };
}

export type FormResult = {
  form: OldForm;
  decisions: number;
  /** First and last decision, as `YYYY-MM`. */
  from: string;
  to: string;
  main: Summary | null;
  /** By break threshold, in the order of `BREAKS`. */
  byBreak: { seconds: number; summary: Summary | null }[];
  /** Review screen only: by what was done on the clip, and by the kind of clip. */
  byWork: { work: ReviewWork; summary: Summary | null }[];
  byClip: { clip: 'generated' | 'failed'; summary: Summary | null }[];
};

const month = (at: number) => new Date(at).toISOString().slice(0, 7);

export function analyse(decisions: readonly Decision[], form: OldForm): FormResult | null {
  const mine = uniqueDecisions(decisions.filter((decision) => decision.form === form));
  if (mine.length === 0) return null;
  const times = mine.map((decision) => decision.at);
  const byBreak = BREAKS.map((seconds) => {
    const { gaps, sessions } = gapsOf(mine, seconds);
    return { seconds, summary: summarize(gaps, sessions), gaps, sessions };
  });
  const [main] = byBreak;
  // A subset has no sessions of its own: they belong to the whole run, so its summary leaves them at zero.
  const pick = <K extends 'work' | 'clip'>(key: K, value: Gap[K]) => summarize(main?.gaps.filter((gap) => gap[key] === value) ?? [], 0);
  return {
    form,
    decisions: mine.length,
    // Not Math.min(...times): an export of a hundred thousand rows would overflow the call stack.
    from: month(times.reduce((a, b) => Math.min(a, b))),
    to: month(times.reduce((a, b) => Math.max(a, b))),
    main: main?.summary ?? null,
    byBreak: byBreak.map(({ seconds, summary }) => ({ seconds, summary })),
    byWork: form === 'review' ? (['verdict', 'tags', 'note'] as const).map((work) => ({ work, summary: pick('work', work) })) : [],
    byClip: form === 'review' ? (['generated', 'failed'] as const).map((clip) => ({ clip, summary: pick('clip', clip) })) : [],
  };
}
