/**
 * The exports of the old Review Desk, read into decisions: who decided what, and when. Two exports exist in the old
 * app itself, and a person makes them (docs/engineering/setup.md, H-15):
 *
 * - Insights, "Export JSON" (or CSV): one row per review, with `reviewer`, `video_id`, `verdict`, `focus_points`,
 *   `notes`, `status` and `updated_at`. A query in the old project's SQL editor may add `created_at`.
 * - UGC, each stack's "Export JSON" (or CSV): one row per pick, with `picked_by`, `video_id`, `pick` and `picked_at`.
 *
 * Only those fields are read. A reviewer's address is turned into a number as it is read and goes no further; nothing
 * else of a row (prompts, file keys, batch names) is kept.
 */

import { parseCsv, parseInstant } from '@hakemli/core';

/** The old screens, and the preset of ours each one is closest to (docs/product/forms.md). */
export type OldForm = 'review' | 'pick';

/** What a reviewer did on one clip of the review screen, from the most to the least work. */
export type ReviewWork = 'note' | 'tags' | 'verdict';

export type Decision = {
  form: OldForm;
  /** The reviewer, as a number that means nothing outside this run. */
  person: number;
  item: string;
  /** Milliseconds since the epoch. */
  at: number;
  work: ReviewWork | null;
  /** `generated` or `failed` for a review, when the export says. */
  clip: 'generated' | 'failed' | null;
};

export type ExportFile = { form: OldForm; timeField: 'created_at' | 'updated_at' | 'picked_at'; rows: number; decisions: Decision[]; skipped: number };

/** Turns addresses into numbers, the same address into the same number across files. */
export class People {
  private readonly seen = new Map<string, number>();

  numberOf(address: string): number {
    const key = address.trim().toLowerCase();
    let number = this.seen.get(key);
    if (number === undefined) {
      number = this.seen.size + 1;
      this.seen.set(key, number);
    }
    return number;
  }
}

/** An array, a JSON array in text, or a Postgres array literal: is anything in it? */
function hasEntries(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return text !== '' && text !== '[]' && text !== '{}';
}

const text = (value: unknown): string => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value));

function rowsOf(content: string, name: string): Record<string, unknown>[] {
  if (/\.json$/i.test(name)) {
    const parsed: unknown = JSON.parse(content);
    if (!Array.isArray(parsed)) throw new Error(`${name}: expected a JSON array of rows`);
    return parsed.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null);
  }
  if (/\.csv$/i.test(name)) return parseCsv(content);
  throw new Error(`${name}: expected a .json or .csv export`);
}

/** Reads one export. Which one it is follows from its columns. */
export function readExport(content: string, name: string, people: People): ExportFile {
  const rows = rowsOf(content, name);
  const columns = new Set(rows.flatMap((row) => Object.keys(row)));

  if (columns.has('picked_by') && columns.has('picked_at')) {
    const decisions: Decision[] = [];
    for (const row of rows) {
      const at = parseInstant(row.picked_at);
      const who = text(row.picked_by);
      const item = text(row.video_id);
      if (at === null || !who || !item) continue;
      decisions.push({ form: 'pick', person: people.numberOf(who), item, at, work: null, clip: null });
    }
    return { form: 'pick', timeField: 'picked_at', rows: rows.length, decisions, skipped: rows.length - decisions.length };
  }

  if (columns.has('reviewer') && (columns.has('created_at') || columns.has('updated_at'))) {
    // The first save of a clip, when the export has it: a later edit (a changed verdict days after) moves `updated_at`.
    const timeField = columns.has('created_at') ? 'created_at' : 'updated_at';
    const decisions: Decision[] = [];
    for (const row of rows) {
      const at = parseInstant(row[timeField]);
      const who = text(row.reviewer);
      const item = text(row.video_id);
      if (at === null || !who || !item) continue;
      const work: ReviewWork = text(row.notes).trim() ? 'note' : hasEntries(row.focus_points) ? 'tags' : 'verdict';
      const status = text(row.status);
      decisions.push({ form: 'review', person: people.numberOf(who), item, at, work, clip: status === 'generated' || status === 'failed' ? status : null });
    }
    return { form: 'review', timeField, rows: rows.length, decisions, skipped: rows.length - decisions.length };
  }

  throw new Error(`${name}: not a review or pick export (it needs reviewer and updated_at, or picked_by and picked_at)`);
}

/**
 * The decisions to count. Two review exports of the same reviews would count every review twice, at two different
 * times: when one has first saves (`created_at`), review files with only last saves are set aside.
 */
export function chooseDecisions(files: readonly { name: string; file: ExportFile }[]): { decisions: Decision[]; unused: string[] } {
  const firstSaves = files.some(({ file }) => file.form === 'review' && file.timeField === 'created_at');
  const unused = firstSaves ? files.filter(({ file }) => file.form === 'review' && file.timeField === 'updated_at').map(({ name }) => name) : [];
  return { decisions: files.filter(({ name }) => !unused.includes(name)).flatMap(({ file }) => file.decisions), unused };
}
