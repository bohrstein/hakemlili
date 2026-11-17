/**
 * Writing a plan: each study through `ops_migrate_study`, then its counts read back through `ops_migrate_counts` and set
 * beside the counts the exports gave (docs/engineering/cutover.md). The report holds counts and slugs only, never an
 * address, so it can be kept with the cutover notes.
 */
import type { Counts, MigrationPlan } from './plan';

/** A call to one of our functions with the service role key, answering the function's result or throwing. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export type StudyResult = { slug: string; name: string; study: string | null; expected: Counts; actual: Counts | null; differences: string[]; error: string | null };

/** Every place two counts disagree, by name: `answers.verdict.good: 12 ≠ 11`. */
export function compareCounts(expected: Counts, actual: Counts): string[] {
  const out: string[] = [];
  for (const key of ['tasks', 'groups', 'grouped', 'responses'] as const) if (expected[key] !== actual[key]) out.push(`${key}: ${expected[key]} ≠ ${actual[key]}`);
  const questions = new Set([...Object.keys(expected.answers), ...Object.keys(actual.answers)]);
  for (const question of [...questions].sort()) {
    const a = expected.answers[question] ?? {};
    const b = actual.answers[question] ?? {};
    for (const value of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if ((a[value] ?? 0) !== (b[value] ?? 0)) out.push(`answers.${question}.${value}: ${a[value] ?? 0} ≠ ${b[value] ?? 0}`);
    }
  }
  return out;
}

const codeOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Applies every study of the plan, one after the other; a study that fails leaves the ones before it written. */
export async function applyPlan(plan: MigrationPlan, rpc: Rpc, target: { org: string; dataset: string }): Promise<StudyResult[]> {
  const results: StudyResult[] = [];
  for (const { plan: study, expected } of plan.studies) {
    try {
      const written = (await rpc('ops_migrate_study', { p_org: target.org, p_dataset: target.dataset, p_plan: study })) as { study: string };
      const actual = (await rpc('ops_migrate_counts', { p_study: written.study })) as Counts;
      results.push({ slug: study.slug, name: study.name, study: written.study, expected, actual, differences: compareCounts(expected, actual), error: null });
    } catch (error) {
      results.push({ slug: study.slug, name: study.name, study: null, expected, actual: null, differences: [], error: codeOf(error) });
      break;
    }
  }
  return results;
}

/** PostgREST over fetch with the service role key. The key never reaches an error or a log line. */
export function serviceRpc(url: string, key: string, fetcher: typeof fetch = fetch): Rpc {
  const base = url.replace(/\/+$/, '');
  return async (fn, args) => {
    const response = await fetcher(`${base}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = body && typeof body === 'object' ? (body as { code?: string; message?: string }) : {};
      throw new Error(`${fn}: ${response.status} ${detail.code ?? ''} ${detail.message ?? ''}`.trim());
    }
    return body;
  };
}

const row = (name: string, expected: number, actual: number | null) => `| ${name} | ${expected} | ${actual ?? '–'} | ${actual === expected ? 'yes' : 'no'} |`;

/** The count report: per study, every count the exports gave beside the database's. */
export function renderReport(plan: MigrationPlan, results: readonly StudyResult[], when: Date): string {
  const lines = [`# Review Desk migration: counts`, '', `Applied ${when.toISOString()}. Old counts come from the exports; new counts from \`ops_migrate_counts\`.`, ''];
  for (const result of results) {
    lines.push(`## ${result.name} (\`${result.slug}\`)`, '');
    if (result.error) {
      lines.push(`Not written: ${result.error}`, '');
      continue;
    }
    lines.push('| Count | Old | New | Equal |', '|---|---|---|---|');
    for (const key of ['tasks', 'groups', 'grouped', 'responses'] as const) lines.push(row(key, result.expected[key], result.actual?.[key] ?? null));
    for (const [question, values] of Object.entries(result.expected.answers).sort(([a], [b]) => (a < b ? -1 : 1))) {
      for (const [value, count] of Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1))) lines.push(row(`${question}: ${value}`, count, result.actual?.answers[question]?.[value] ?? 0));
    }
    lines.push('', result.differences.length === 0 ? 'Every count is equal.' : `**${result.differences.length} differences:** ${result.differences.join('; ')}`, '');
  }
  const skipped = plan.studies.length - results.length;
  if (skipped > 0) lines.push(`${skipped} studies were not attempted after the failure above.`, '');
  if (Object.keys(plan.notes).length > 0) {
    lines.push('## Left out or changed', '');
    for (const [what, count] of Object.entries(plan.notes)) if (count > 0) lines.push(`- ${what}: ${count}`);
    lines.push('');
  }
  return lines.join('\n');
}
