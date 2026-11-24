/**
 * The commands of `hakemli` (docs/engineering/cli.md). Each takes its arguments and a context (the API client, files,
 * a progress line) and returns what is printed as JSON. A refusal is the database's own (`DbError`); a mistake in the
 * command itself is a `UsageError`. `blind` needs no key: it reads and writes files only.
 */
import { basename } from 'node:path';
import { validateSpec, withPanelTerms } from '@hakemli/core';
import {
  DbError,
  STUDY_STATUSES,
  beginImport,
  confirmFields,
  createDataset,
  failImport,
  getDataset,
  getStudy,
  listConnections,
  listDatasets,
  listFields,
  listImportProblems,
  listImports,
  listStudies,
  listVariants,
  publishStudy,
  runImport,
  saveStudy,
  setStudyStatus,
  validateStudy,
  FIELD_TYPES,
  FIELD_VISIBILITY,
  type StudyStatus,
} from '@hakemli/db';
import { z } from 'zod';
import { newSalt, planBlind, type BlindMap } from './blind';
import type { ApiClient } from './http';
import { studyResults } from './results';

export class UsageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'UsageError';
    this.code = code;
  }
}

/** A result that is an answer, not a failure, but should end the process with a non-zero code (a spec that fails its check). */
export type Outcome = { value: unknown; failed?: boolean };

export type Context = {
  /** The API client; absent when no key is configured (only `blind` and `help` run then). */
  client: ApiClient | null;
  readFile(path: string): Promise<Uint8Array>;
  exists(path: string): Promise<boolean>;
  /** Writes a new file and refuses one that is there; `mode` 0o600 keeps it to its owner. */
  writeNew(path: string, content: string, options?: { mode?: number }): Promise<void>;
  progress(line: string): void;
};

export const USAGE = `hakemli: Hakemli from the command line, with an organization key (Settings > API keys).

Settings: HAKEMLI_API (the address you sign in at) and HAKEMLI_KEY (read -s HAKEMLI_KEY && export HAKEMLI_KEY).
Every command prints JSON.

  hakemli whoami
  hakemli connections
  hakemli datasets
  hakemli dataset <dataset-id>
  hakemli dataset create --connection <connection-id> --name <name>
  hakemli fields confirm <dataset-id> <fields.json>
  hakemli import <dataset-id> <manifest.jsonl> [--label <label>]
  hakemli studies
  hakemli study <study-id>
  hakemli study validate <spec.json>
  hakemli study save <spec.json> [--id <study-id>]
  hakemli study publish <study-id>
  hakemli study status <study-id> published|paused|closed
  hakemli results <study-id> [--by field:<key>|variant|import]
  hakemli blind <manifest.jsonl> --to <s3://bucket/folder/> [--base <s3://bucket/prefix/>] [--map <blind-map.json>] [--out <folder>]
`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** `--name value` pairs and the rest, in order. A flag without a value is a usage error. */
export function parseArgs(argv: readonly string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError('usage', `${arg} needs a value.`);
    flags[arg.slice(2)] = value;
    i += 1;
  }
  return { positional, flags };
}

function id(value: string | undefined, what: string): string {
  if (!value || !UUID.test(value)) throw new UsageError('usage', `Give the ${what}'s id (a UUID).`);
  return value.toLowerCase();
}

function only(flags: Record<string, string>, allowed: readonly string[]): void {
  const extra = Object.keys(flags).find((flag) => !allowed.includes(flag));
  if (extra) throw new UsageError('usage', `Unknown option --${extra}.`);
}

async function readJson(context: Context, path: string | undefined, what: string): Promise<unknown> {
  if (!path) throw new UsageError('usage', `Give the ${what} file.`);
  const bytes = await context.readFile(path).catch(() => {
    throw new UsageError('unreadable', `Cannot read ${basename(path)}.`);
  });
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new UsageError('json', `${basename(path)} is not JSON.`);
  }
}

function client(context: Context): ApiClient {
  if (!context.client) throw new UsageError('no_key', 'This command calls Hakemli: set HAKEMLI_API and HAKEMLI_KEY.');
  return context.client;
}

const org = async (context: Context) => (await client(context).whoami()).org;

const fieldsFile = z.array(z.object({ key: z.string().min(1), type: z.enum(FIELD_TYPES), visibility: z.enum(FIELD_VISIBILITY), label: z.string().nullable().default(null) }).strict()).min(1);

export async function run(argv: readonly string[], context: Context): Promise<Outcome> {
  const [command, ...rest] = argv;
  const { positional, flags } = parseArgs(rest);
  switch (command) {
    case undefined:
    case 'help':
    case '--help':
      return { value: { usage: USAGE } };

    case 'whoami':
      only(flags, []);
      return { value: await client(context).whoami() };

    case 'connections':
      only(flags, []);
      return { value: await listConnections(client(context), await org(context)) };

    case 'datasets':
      only(flags, []);
      return { value: await listDatasets(client(context), await org(context)) };

    case 'dataset': {
      if (positional[0] === 'create') {
        only(flags, ['connection', 'name']);
        if (!flags.name) throw new UsageError('usage', 'Give the dataset a --name.');
        const made = await createDataset(client(context), await org(context), id(flags.connection, 'connection'), flags.name);
        return { value: { id: made } };
      }
      only(flags, []);
      const datasetId = id(positional[0], 'dataset');
      const api = client(context);
      const dataset = await getDataset(api, datasetId);
      if (!dataset) throw new DbError('not_found');
      const [fields, variants, imports] = await Promise.all([listFields(api, datasetId), listVariants(api, datasetId), listImports(api, datasetId)]);
      return { value: { ...dataset, fields, variants, imports } };
    }

    case 'fields': {
      if (positional[0] !== 'confirm') throw new UsageError('usage', 'hakemli fields confirm <dataset-id> <fields.json>');
      only(flags, []);
      const datasetId = id(positional[1], 'dataset');
      const parsed = fieldsFile.safeParse(await readJson(context, positional[2], 'fields'));
      if (!parsed.success) throw new UsageError('invalid', 'The fields file is a list of { key, type, visibility, label }.');
      await confirmFields(client(context), datasetId, parsed.data);
      return { value: await listFields(client(context), datasetId) };
    }

    case 'import': {
      only(flags, ['label']);
      const datasetId = id(positional[0], 'dataset');
      const path = positional[1];
      if (!path) throw new UsageError('usage', 'Give the manifest file (JSON Lines).');
      const bytes = await context.readFile(path).catch(() => {
        throw new UsageError('unreadable', `Cannot read ${basename(path)}.`);
      });
      const name = basename(path);
      const label = (flags.label ?? name).trim().slice(0, 80);
      const api = client(context);
      const importId = await beginImport(api, datasetId, { label: label || 'import', source: 'upload', sourceRef: name.slice(0, 1024), sourceSize: bytes.length });
      try {
        const counts = await runImport(api, importId, async (offset, length) => bytes.subarray(offset, offset + length), (step) => {
          if (!step.done) context.progress(`${step.cursor.lines} lines read, ${step.counts.imported + step.counts.updated} items written`);
        });
        const problems = counts.rejected > 0 || counts.mismatched > 0 ? (await listImportProblems(api, importId)).slice(0, 50) : [];
        return { value: { import: importId, counts, problems }, failed: counts.rejected > 0 };
      } catch (error) {
        // Close it now rather than leave it running for the next import to close.
        await failImport(api, importId).catch(() => undefined);
        throw error;
      }
    }

    case 'studies':
      only(flags, []);
      return { value: await listStudies(client(context), await org(context)) };

    case 'study': {
      const [action, target, extra] = positional;
      if (action === 'validate' || action === 'save') {
        only(flags, action === 'save' ? ['id'] : []);
        const given = await readJson(context, target, 'spec');
        // Checked on this machine first, every problem at once, before the database is asked.
        const check = validateSpec(given);
        if (!check.ok) return { value: { ok: false, problems: check.problems }, failed: true };
        // A panel study carries its form's estimate and reward, worked out here as the console does (D-046).
        const spec = withPanelTerms(given as Record<string, unknown>, check.form);
        if (action === 'validate') {
          const validation = await validateStudy(client(context), await org(context), spec, check.form);
          return { value: validation, failed: !validation.ok };
        }
        const saved = await saveStudy(client(context), await org(context), { ...(flags.id ? { id: id(flags.id, 'study') } : {}), spec, form: check.form });
        return { value: { id: saved } };
      }
      if (action === 'publish') {
        only(flags, []);
        const studyId = id(target, 'study');
        return { value: { id: studyId, ...(await publishStudy(client(context), studyId)) } };
      }
      if (action === 'status') {
        only(flags, []);
        const studyId = id(target, 'study');
        const status = extra as StudyStatus | undefined;
        if (!status || status === 'draft' || !STUDY_STATUSES.includes(status)) throw new UsageError('usage', 'The status is published, paused or closed.');
        await setStudyStatus(client(context), studyId, status);
        return { value: { id: studyId, status } };
      }
      only(flags, []);
      const study = await getStudy(client(context), id(action, 'study'));
      if (!study) throw new DbError('not_found');
      return { value: study };
    }

    case 'results': {
      only(flags, ['by']);
      return { value: await studyResults(client(context), id(positional[0], 'study'), { by: flags.by ?? null }) };
    }

    case 'blind': {
      only(flags, ['to', 'base', 'map', 'out']);
      const path = positional[0];
      if (!path || !flags.to) throw new UsageError('usage', 'hakemli blind <manifest.jsonl> --to <s3://bucket/folder/> [--base <s3://bucket/prefix/>]');
      const manifest = new TextDecoder().decode(
        await context.readFile(path).catch(() => {
          throw new UsageError('unreadable', `Cannot read ${basename(path)}.`);
        }),
      );
      let salt = newSalt();
      if (flags.map) {
        const previous = z.object({ salt: z.string().regex(/^[0-9a-f]{64}$/) }).safeParse(await readJson(context, flags.map, 'map'));
        if (!previous.success) throw new UsageError('invalid', 'The map is not one this command wrote.');
        salt = previous.data.salt;
      }
      const plan = planBlind(manifest, { to: flags.to, ...(flags.base ? { base: flags.base } : {}), salt });
      if ('error' in plan) throw new UsageError(plan.error, plan.error === 'bad_to' ? '--to must be a folder address, s3://bucket/folder/ or gs://bucket/folder/.' : '--base must be a folder address.');
      const out = (flags.out ?? '.').replace(/\/+$/, '') || '/';
      const files = { manifest: `${out}/manifest.blind.jsonl`, script: `${out}/copy-blind.sh`, map: `${out}/blind-map.json` };
      // All three or none: a plan half written next to an older one would mix two salts.
      for (const file of Object.values(files)) if (await context.exists(file)) throw new UsageError('exists', `${file} is there already; move it or pick another --out.`);
      await context.writeNew(files.manifest, plan.manifest);
      await context.writeNew(files.script, plan.script, { mode: 0o755 });
      await context.writeNew(files.map, `${JSON.stringify(plan.map satisfies BlindMap, null, 2)}\n`, { mode: 0o600 });
      return {
        value: {
          items: plan.items,
          copies: plan.copies.length,
          problems: plan.problems,
          files,
          next: 'Run the script with your own credentials, import the new manifest, and keep blind-map.json to yourself: it names each file\'s variant.',
        },
        failed: plan.problems.length > 0,
      };
    }

    default:
      throw new UsageError('usage', `Unknown command ${command}. Run hakemli help.`);
  }
}
