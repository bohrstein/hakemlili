/**
 * pnpm --filter @hakemli/timing-baseline baseline [--out <file>] <export> [<export> ...]
 *
 * Reads exports of the old Review Desk (docs/engineering/setup.md, H-15) and writes docs/plan/timing-baseline.md. It
 * reads files and writes one document; it never connects to anything.
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { People, chooseDecisions, readExport } from './exports';
import { renderReport } from './report';
import { analyse } from './timing';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFAULT_OUT = resolve(REPO, 'docs/plan/timing-baseline.md');

/** True when `path` lies inside the repository, where an export could be committed by mistake. */
export function insideRepository(path: string, repo: string = REPO): boolean {
  const from = relative(realpathSync(repo), realpathSync(path));
  return !isAbsolute(from) && from !== '..' && !from.startsWith(`..${sep}`);
}

function main(argv: string[]): number {
  // pnpm runs the script in this package's folder; paths on the command line are meant from where it was typed.
  const here = process.env.INIT_CWD ?? process.cwd();
  let out = DEFAULT_OUT;
  const inputs: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg === '--out') out = resolve(here, argv[++i] ?? '');
    else inputs.push(resolve(here, arg));
  }
  if (inputs.length === 0) {
    console.error('usage: baseline [--out <file>] <review or pick export> [...]');
    return 2;
  }
  // The exports hold reviewers' e-mail addresses: they stay outside the tree, where nothing can commit them.
  const inside = inputs.filter((path) => insideRepository(path));
  if (inside.length > 0) {
    console.error(`Keep the exports outside the repository; they hold reviewers' addresses: ${inside.map((p) => basename(p)).join(', ')}`);
    return 2;
  }

  const people = new People();
  const files = inputs.map((path) => ({ name: basename(path), file: readExport(readFileSync(path, 'utf8'), basename(path), people) }));
  const { decisions, unused } = chooseDecisions(files);
  const review = analyse(decisions, 'review');
  const pick = analyse(decisions, 'pick');
  const report = renderReport({
    generatedOn: new Date().toISOString().slice(0, 10),
    files,
    unused,
    results: { ...(review ? { review } : {}), ...(pick ? { pick } : {}) },
  });
  writeFileSync(out, report);
  for (const { name, file } of files) {
    const note = unused.includes(name) ? ' (not used: a file with first saves was given)' : '';
    console.log(`${name}: ${file.form}, ${file.rows} rows, ${file.skipped} without a person, clip or time${note}`);
  }
  console.log(`wrote ${out.startsWith(REPO + sep) ? relative(REPO, out) : out}`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
