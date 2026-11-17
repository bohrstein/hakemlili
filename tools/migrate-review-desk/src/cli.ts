// The operator's commands for moving the old Review Desk into Hakemli (docs/engineering/cutover.md). Run them in your own
// terminal; the exports, the plan and the service role key stay out of the repository and out of any file.
//
//   pnpm --filter @hakemli/migrate-review-desk migrate plan <exports...> --out <plan.json> [--prefix review-desk]
//
//   export SUPABASE_URL=https://<project>.supabase.co
//   read -s SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
//   pnpm --filter @hakemli/migrate-review-desk migrate apply <plan.json> --org <uuid> --dataset <uuid> --report <report.md>
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPlan, renderReport, serviceRpc } from './apply';
import { readFile } from './exports';
import { buildPlan, type MigrationPlan } from './plan';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Whether a path lies inside the repository (where addresses must never be written). */
export function insideRepository(path: string, repo: string = REPO): boolean {
  const existing = existsSync(path) ? path : dirname(path);
  const from = relative(realpathSync(repo), join(realpathSync(existing), existsSync(path) ? '' : basename(path)));
  return !isAbsolute(from) && from !== '..' && !from.startsWith(`..${sep}`);
}

function flags(argv: readonly string[]) {
  const named: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg.startsWith('--')) named[arg.slice(2)] = argv[++i] ?? '';
    else positional.push(arg);
  }
  return { named, positional };
}

function plan(argv: readonly string[], here: string): number {
  const { named, positional } = flags(argv);
  const out = named.out ? resolve(here, named.out) : '';
  const inputs = positional.map((path) => resolve(here, path));
  if (!out || inputs.length === 0) {
    console.error('usage: migrate plan <exports...> --out <plan.json> [--prefix review-desk]');
    return 2;
  }
  const inside = [...inputs, out].filter((path) => insideRepository(path));
  if (inside.length > 0) {
    console.error(`Keep the exports and the plan outside the repository; they hold reviewers' addresses: ${inside.map((p) => basename(p)).join(', ')}`);
    return 2;
  }
  const files = inputs.map((path) => readFile(readFileSync(path, 'utf8'), basename(path)));
  const migration = buildPlan(files, named.prefix ? { prefix: named.prefix } : {});
  writeFileSync(out, `${JSON.stringify(migration)}\n`);
  for (const { plan: study, expected } of migration.studies) {
    console.log(`${study.slug}: ${expected.tasks} tasks, ${expected.groups} groups, ${expected.responses} responses`);
  }
  console.log(`${migration.reviewers.length} reviewers must be members of the organization first`);
  for (const [what, count] of Object.entries(migration.notes)) console.log(`  ${what}: ${count}`);
  console.log(`written: ${out}`);
  return 0;
}

async function apply(argv: readonly string[], here: string): Promise<number> {
  const { named, positional } = flags(argv);
  const [file] = positional;
  const report = named.report ? resolve(here, named.report) : '';
  if (!file || !UUID.test(named.org ?? '') || !UUID.test(named.dataset ?? '') || !report) {
    console.error('usage: migrate apply <plan.json> --org <uuid> --dataset <uuid> --report <report.md>');
    return 2;
  }
  const url = process.env.SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !key) {
    console.error('needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in this shell (read -s the key; never paste it into a file)');
    return 2;
  }
  const migration = JSON.parse(readFileSync(resolve(here, file), 'utf8')) as MigrationPlan;
  if (migration.version !== 1) {
    console.error('not a migration plan of this tool');
    return 2;
  }
  const results = await applyPlan(migration, serviceRpc(url, key), { org: named.org as string, dataset: named.dataset as string });
  writeFileSync(report, renderReport(migration, results, new Date()));
  for (const result of results) {
    console.log(`${result.slug}: ${result.error ? `not written (${result.error})` : result.differences.length === 0 ? 'every count equal' : `${result.differences.length} differences`}`);
  }
  console.log(`report: ${report}`);
  return results.every((result) => !result.error && result.differences.length === 0) && results.length === migration.studies.length ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
  // pnpm runs the script in this package's folder; paths on the command line are meant from where it was typed.
  const here = process.env.INIT_CWD ?? process.cwd();
  const [command, ...rest] = argv;
  if (command === 'plan') return plan(rest, here);
  if (command === 'apply') return apply(rest, here);
  console.error('commands: plan, apply (see the top of src/cli.ts)');
  return 2;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
}
