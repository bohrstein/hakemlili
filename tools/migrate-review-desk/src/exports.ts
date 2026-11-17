/**
 * The exports of the old Review Desk, read for the migration (docs/engineering/cutover.md). A person makes them in the
 * old app or its SQL editor, read-only (AGENTS.md, rule 9):
 *
 * - reviews: the Insights "Export JSON" (or CSV), one row per review: `video_id`, `reviewer`, `verdict` (1, -1 or
 *   empty), `focus_points`, `notes`, `status` (`generated` or `failed`), `created_at`, `updated_at`;
 * - picks: the UGC stacks' "Export JSON" (or CSV), one row per pick: `video_id`, `pick`, `picked_by`, `picked_at`;
 * - groups: `select letter, position, video_id from review_group_items` (or `number` for the UGC groups) as CSV.
 *
 * Which one a file is follows from its columns. These hold reviewers' addresses: they and the plan made from them stay
 * outside the repository.
 */
import { parseCsv, parseInstant } from '@hakemli/core';

export type Review = { item: string; reviewer: string; verdict: 1 | -1 | null; focus: string[]; notes: string; failed: boolean; createdAt: number; updatedAt: number };
export type Pick = { item: string; pick: 'sure' | 'maybe' | 'no'; by: string; at: number };
export type GroupRow = { group: number; position: number; item: string };

export type ReadFile =
  | { kind: 'reviews'; rows: Review[]; skipped: number }
  | { kind: 'picks'; rows: Pick[]; skipped: number }
  | { kind: 'groups'; rows: GroupRow[]; skipped: number; letters: boolean };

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

/** A Postgres array literal (`{a,"b c"}`), a JSON array in text, or an array: its elements as text. */
export function readList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(text).filter((entry) => entry.trim() !== '');
  const raw = text(value).trim();
  if (raw === '' || raw === '{}' || raw === '[]') return [];
  if (raw.startsWith('[')) {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(text).filter((entry) => entry.trim() !== '') : [];
  }
  if (raw.startsWith('{') && raw.endsWith('}')) {
    const out: string[] = [];
    let current = '';
    let quoted = false;
    let any = false;
    for (let i = 1; i < raw.length - 1; i += 1) {
      const char = raw[i];
      if (quoted) {
        if (char === '\\') {
          current += raw[i + 1] ?? '';
          i += 1;
        } else if (char === '"') quoted = false;
        else current += char;
      } else if (char === '"') {
        quoted = true;
        any = true;
      } else if (char === ',') {
        out.push(current);
        current = '';
        any = false;
      } else {
        current += char;
        any = true;
      }
    }
    if (any || current) out.push(current);
    return out.filter((entry) => entry.trim() !== '' && entry !== 'NULL');
  }
  return [raw];
}

/** Reads one export; which one it is follows from its columns. */
export function readFile(content: string, name: string): ReadFile {
  const rows = rowsOf(content, name);
  const columns = new Set(rows.flatMap((row) => Object.keys(row)));

  if (columns.has('picked_by') && columns.has('pick')) {
    const picks: Pick[] = [];
    for (const row of rows) {
      const at = parseInstant(row.picked_at);
      const pick = text(row.pick);
      const by = text(row.picked_by).trim().toLowerCase();
      const item = text(row.video_id).trim();
      if (at === null || !by || !item || (pick !== 'sure' && pick !== 'maybe' && pick !== 'no')) continue;
      picks.push({ item, pick, by, at });
    }
    return { kind: 'picks', rows: picks, skipped: rows.length - picks.length };
  }

  if (columns.has('reviewer') && columns.has('video_id') && (columns.has('updated_at') || columns.has('created_at'))) {
    const reviews: Review[] = [];
    for (const row of rows) {
      const updatedAt = parseInstant(row.updated_at) ?? parseInstant(row.created_at);
      const createdAt = parseInstant(row.created_at) ?? updatedAt;
      const reviewer = text(row.reviewer).trim().toLowerCase();
      const item = text(row.video_id).trim();
      const raw = text(row.verdict).trim();
      const verdict = raw === '1' ? 1 : raw === '-1' ? -1 : raw === '' || raw === 'null' ? null : undefined;
      if (createdAt === null || updatedAt === null || !reviewer || !item || verdict === undefined) continue;
      reviews.push({ item, reviewer, verdict, focus: readList(row.focus_points), notes: text(row.notes), failed: text(row.status) === 'failed', createdAt, updatedAt });
    }
    return { kind: 'reviews', rows: reviews, skipped: rows.length - reviews.length };
  }

  if ((columns.has('letter') || columns.has('number')) && columns.has('position') && columns.has('video_id')) {
    const letters = columns.has('letter');
    const groups: GroupRow[] = [];
    for (const row of rows) {
      const letter = text(row.letter).trim().toUpperCase();
      const group = letters ? (/^[A-Z]$/.test(letter) ? letter.charCodeAt(0) - 64 : NaN) : Number(row.number);
      const position = Number(row.position);
      const item = text(row.video_id).trim();
      if (!Number.isInteger(group) || group < 1 || !Number.isInteger(position) || position < 1 || !item) continue;
      groups.push({ group, position, item });
    }
    return { kind: 'groups', rows: groups, skipped: rows.length - groups.length, letters };
  }

  throw new Error(`${name}: not a review, pick or group export (see the columns at the top of src/exports.ts)`);
}
