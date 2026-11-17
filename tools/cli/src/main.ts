/**
 * `hakemli`: the entry point. Reads the settings, runs one command and prints its answer as JSON on stdout; a refusal
 * or a mistake goes to stderr as JSON (`{ "error": code, "message": ... }`), never with the key in it.
 *
 * Exit codes: 0 done; 1 refused or failed its check (the answer says why); 2 a mistake in the command or the settings;
 * 3 Hakemli could not be reached or answered something unreadable.
 */
import { constants } from 'node:fs';
import { access, open, readFile } from 'node:fs/promises';
import { DbError } from '@hakemli/db';
import { run, UsageError, type Context } from './commands';
import { CONFIG_HELP, configFrom } from './config';
import { apiClient, type Fetch } from './http';
import { ViewError } from './results';

const MESSAGES: Record<string, string> = {
  signed_out: 'The key is not a live key: check HAKEMLI_KEY, or make a new one in Settings > API keys.',
  forbidden: 'The key may not do this: its role or its organization does not reach it.',
  invalid: 'Hakemli refused the input as it is.',
  not_found: 'There is no such thing in the key\'s organization.',
  conflict: 'Something of that name was made at the same moment; try again.',
  in_use: 'Not now: it is in use, or it is past the step this needs.',
  over_budget: 'The key has used up today\'s calls (its daily limit, in UTC).',
  unexpected: 'Hakemli answered something this version cannot read.',
  unavailable: 'Hakemli could not be reached.',
};

export type Io = { env: Record<string, string | undefined>; fetch: Fetch; out(text: string): void; err(text: string): void; context?: Partial<Context> };

const defaultIo = (): Io => ({
  env: process.env,
  fetch: (url, init) => fetch(url, init),
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
});

async function writeNew(path: string, content: string, { mode = 0o644 }: { mode?: number } = {}): Promise<void> {
  // O_EXCL: an existing file is never overwritten, a map least of all.
  const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, mode).catch((error: NodeJS.ErrnoException) => {
    throw new UsageError(error.code === 'EEXIST' ? 'exists' : 'unwritable', error.code === 'EEXIST' ? `${path} is there already; move it or pick another --out.` : `Cannot write ${path}.`);
  });
  try {
    await handle.writeFile(content);
  } finally {
    await handle.close();
  }
}

export async function main(argv: readonly string[], io: Io = defaultIo()): Promise<number> {
  const print = (stream: (text: string) => void, value: unknown) => stream(`${JSON.stringify(value, null, 2)}\n`);
  const config = configFrom(io.env);
  // Without settings only the commands that need no key run; the others say which setting is missing.
  const command = argv[0];
  const offline = command === undefined || command === 'help' || command === '--help' || command === 'blind';
  if (!config.ok && !offline) {
    print(io.err, { error: config.problem, message: CONFIG_HELP[config.problem] });
    return 2;
  }
  const context: Context = {
    client: config.ok ? apiClient({ ...config.config, fetch: io.fetch }) : null,
    readFile: async (path) => new Uint8Array(await readFile(path)),
    exists: (path) => access(path).then(() => true, () => false),
    writeNew,
    progress: (line) => io.err(`${line}\n`),
    ...io.context,
  };
  try {
    const outcome = await run(argv, context);
    print(io.out, outcome.value);
    return outcome.failed ? 1 : 0;
  } catch (error) {
    if (error instanceof UsageError) {
      print(io.err, { error: error.code, message: error.message });
      return 2;
    }
    if (error instanceof ViewError) {
      print(io.err, { error: 'invalid', message: error.message });
      return 2;
    }
    if (error instanceof DbError) {
      print(io.err, { error: error.code, message: MESSAGES[error.code] ?? MESSAGES.unavailable });
      return error.code === 'unavailable' || error.code === 'unexpected' ? 3 : 1;
    }
    print(io.err, { error: 'unavailable', message: MESSAGES.unavailable });
    return 3;
  }
}

// Run as a script (`pnpm hakemli ...` or the bin), not when imported by a test.
if (process.argv[1] && /[\\/]main\.ts$/.test(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
