/** The document `docs/plan/timing-baseline.md`, written from the analysis. Numbers only: no person, clip or batch. */
import type { ExportFile, OldForm } from './exports';
import { MEASURED_BY, PARTLY, PRESETS } from './presets';
import { BREAKS, ENOUGH, type FormResult, type Summary } from './timing';

export type ReportInput = {
  generatedOn: string;
  files: { name: string; file: ExportFile }[];
  /** Files read but not counted (`chooseDecisions`). */
  unused?: readonly string[];
  results: Partial<Record<OldForm, FormResult>>;
};

const s = (value: number) => (Number.isFinite(value) ? value.toFixed(1) : '-');
const n = (value: number) => value.toLocaleString('en-US');
const usable = (summary: Summary | null): summary is Summary => summary !== null && summary.gaps >= ENOUGH;

function cells(summary: Summary | null): string {
  if (!summary) return '- | - | 0 | 0 | 0 | -';
  const note = summary.gaps < ENOUGH ? ' (too few)' : '';
  return `${s(summary.median)}${note} | ${s(summary.p25)}-${s(summary.p75)} | ${n(summary.gaps)} | ${n(summary.people)} | ${n(summary.sessions)} | ${s(summary.medianOfPeople)}`;
}

function subsetCells(summary: Summary | null): string {
  if (!summary) return '- | - | 0 | 0';
  const note = summary.gaps < ENOUGH ? ' (too few)' : '';
  return `${s(summary.median)}${note} | ${s(summary.p25)}-${s(summary.p75)} | ${n(summary.gaps)} | ${n(summary.people)}`;
}

/** A bullet wrapped at 120 characters, its later lines indented under the first. */
function bullet(text: string): string[] {
  const lines: string[] = [];
  let line = '-';
  for (const word of text.split(' ')) {
    if (line.length + 1 + word.length > 120) {
      lines.push(line);
      line = ' ';
    }
    line += ` ${word}`;
  }
  return [...lines, line];
}

const period = (from: string, to: string) => (from === to ? `in ${from}` : `from ${from} to ${to}`);

const WORK_LABEL = { verdict: 'Verdict only', tags: 'With focus points, no note', note: 'With a note' } as const;
const CLIP_LABEL = { generated: 'A generated video', failed: 'A failed attempt (text output)' } as const;

export function renderReport({ generatedOn, files, unused = [], results }: ReportInput): string {
  const [main] = BREAKS;
  const lines: string[] = [];
  const out = (...more: string[]) => lines.push(...more);
  const measured = (Object.keys(MEASURED_BY) as OldForm[]).filter((form) => results[form]);

  out(
    '# Timing baseline',
    '',
    `Seconds per task from the old Review Desk, for pricing before Hakemli has its own measurements (task \`P0-11\`;`,
    '`../product/forms.md`, "Estimating time"). Written by `pnpm --filter @hakemli/timing-baseline baseline <exports>`',
    `on ${generatedOn}. Do not edit by hand: run it again on a newer export.`,
    '',
    '## Result',
    '',
    `Break threshold ${main} s. Seconds are the median of the gaps; "middle half" is the 25th to 75th percentile.`,
    '',
    '| Preset | Old screen | Median s | Middle half s | Gaps | Reviewers | Sessions | Median of reviewers\' medians s |',
    '|---|---|---|---|---|---|---|---|',
  );
  for (const form of measured) {
    const result = results[form] as FormResult;
    out(`| \`${MEASURED_BY[form].preset}\` | ${MEASURED_BY[form].screen} | ${cells(result.main)} |`);
  }
  if (measured.length === 0) out('| - | No export was given | - | - | 0 | 0 | 0 | - |');
  out('');
  for (const form of measured) {
    const result = results[form] as FormResult;
    const short = usable(result.main) ? '' : ` Fewer than ${ENOUGH} gaps: listed, not a baseline.`;
    out(...bullet(`\`${MEASURED_BY[form].preset}\`: ${n(result.decisions)} decisions ${period(result.from, result.to)}. ${MEASURED_BY[form].caveat}.${short}`));
  }

  const review = results.review;
  if (review) {
    out(
      '',
      '### The review screen, by what was done on the clip',
      '',
      '| Done on the clip | Median s | Middle half s | Gaps | Reviewers |',
      '|---|---|---|---|---|',
      ...review.byWork.map(({ work, summary }) => `| ${WORK_LABEL[work]} | ${subsetCells(summary)} |`),
    );
    if (review.byClip.some(({ summary }) => summary)) {
      out(
        '',
        '| Clip | Median s | Middle half s | Gaps | Reviewers |',
        '|---|---|---|---|---|',
        ...review.byClip.map(({ clip, summary }) => `| ${CLIP_LABEL[clip]} | ${subsetCells(summary)} |`),
      );
    }
  }

  if (measured.length > 0) {
    out('', '### How much the break threshold matters', '', `| Preset | ${BREAKS.map((b) => `Median at ${b} s (gaps)`).join(' | ')} |`, `|---|${BREAKS.map(() => '---').join('|')}|`);
    for (const form of measured) {
      const result = results[form] as FormResult;
      out(`| \`${MEASURED_BY[form].preset}\` | ${result.byBreak.map(({ summary }) => (summary ? `${s(summary.median)} (${n(summary.gaps)})` : '-')).join(' | ')} |`);
    }
  }

  out(
    '',
    '## Method',
    '',
    '- The old app did not time a task. It kept when each decision was saved, so the time of a task is the gap between',
    '  one reviewer\'s decision and their previous one. The gap belongs to the later decision.',
    `- A gap longer than the break threshold (${main} s) is a pause: it ends a session and is left out. Gaps of zero (two`,
    '  saves in the same instant) are left out too. The first decision of a session has no gap.',
    '- The review export keeps one row per clip and reviewer. With `created_at` (the first save, from the SQL query in',
    '  `../engineering/setup.md`, H-15) a later edit cannot move a clip; with only `updated_at` (the app\'s own export) a',
    '  clip whose verdict was changed later counts at its last save.',
    '- The median of reviewers\' medians is given beside the overall median, so one fast or busy reviewer does not set the',
    `  number alone. Fewer than ${ENOUGH} gaps is listed but not used, as the live estimate waits for ${ENOUGH} responses.`,
    '- Read-only: the exports were made by a person in the old app; the tool reads files and writes this document. A',
    '  reviewer\'s address becomes a number as it is read and appears nowhere.',
    '',
    '## Sources',
    '',
    '| File | Old screen | Time field | Rows | Rows without a person, clip or time | Used |',
    '|---|---|---|---|---|---|',
    ...files.map(
      ({ name, file }) =>
        `| \`${name}\` | ${file.form === 'review' ? 'review feed' : 'UGC picks'} | \`${file.timeField}\` | ${n(file.rows)} | ${n(file.skipped)} | ${unused.includes(name) ? 'No: a file with first saves was given' : 'Yes'} |`,
    ),
    '',
    '## Presets with no data',
    '',
    'The old Review Desk had two screens, so every other preset starts from the default in `../product/forms.md` until a',
    'study of ours has 30 responses:',
    '',
  );
  const covered = new Set(measured.map((form) => MEASURED_BY[form].preset));
  for (const preset of PRESETS) {
    if (covered.has(preset)) continue;
    const partly = PARTLY[preset];
    out(`- \`${preset}\`${partly && review ? `: ${partly}` : ''}`);
  }
  out('');
  return lines.join('\n');
}
