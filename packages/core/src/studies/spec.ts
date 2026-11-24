/**
 * A study as one document (docs/product/studies.md, "Spec"). The console, and later the CLI, the API and coding agents,
 * all write this document; this schema is the source of truth for its shape. The database checks the same rules in
 * `0006_studies.sql` (`private.study_spec_problem`), all but the form's: the form is resolved here (`validateSpec`) and
 * the database checks the resolved form's shape.
 *
 * Problems are a stable `code` and a dotted `at`, as for forms and slices, so the editor can say them in the reader's
 * language and point at the key.
 */
import { z } from 'zod';
import { LOCALES, type Locale } from '../locale';
import { parseSliceDefinition, type SliceDefinition, type SliceProblemCode } from '../slices/schema';
import type { FormProblemCode } from '../forms/schema';

export const SPEC_LIMITS = {
  nameLength: 120,
  sliceNameLength: 80,
  variantLength: 100,
  seedLength: 100,
  responsesPerTask: 20,
  groupSize: 1_000,
  balanceBy: 5,
  /** A panel study's reward per task, in kuruş: at most 1,000 TL (D-046). */
  rewardMinor: 100_000,
  /** The estimate a panel study freezes, in seconds per task. */
  secondsPerTask: 3_600,
} as const;

export const RESPONSE_MODES = ['independent', 'shared'] as const;
export type ResponseMode = (typeof RESPONSE_MODES)[number];

/**
 * Which variants meet. A pair: two named ones, or every two variants a case has. A set: the variants it shows, three to
 * eight, each in the slot of its place in the list (D-043). A set that scores every item against a pinned reference
 * (`multi_ref`) may name the compared variant that is the reference itself, hidden among the items (MUSHRA): its
 * results are then read against it.
 */
export type Pairing = { compare: string[]; hidden_reference?: string } | { all_pairs: true };

/** How many variants `compare` may name: a pair's two, up to a set's eight. */
export const COMPARE_LIMITS = { min: 2, max: 8 } as const;

export type Grouping = {
  /** Tasks per group; the tasks are dealt into `ceil(tasks / size)` groups of nearly equal size. */
  size: number;
  /** The deal's seed; the study's `seed` when not given. */
  seed?: string;
  /** Field keys the deal balances over, so every group gets the same mix (of the item in slot a). */
  balance_by?: string[];
};

export type StudySpec = {
  name: string;
  /** The study's language: the preset labels a form takes when it does not write its own. */
  language: Locale;
  /** A dataset's slug in the organization. */
  dataset: string;
  /** The name of a frozen slice of the dataset, or a definition frozen when the study is published. */
  slice: string | SliceDefinition;
  /** A preset with overrides, or a full form definition (`resolveForm`). */
  form: Record<string, unknown>;
  pairing?: Pairing;
  /**
   * Who answers: the organization's own members (`internal`), the people of one of its panels (`panel`, by the panel's
   * slug), or whoever holds one of its public links (`link`), with or without an account (D-046). A panel or link study
   * is a queue: independent answers and no groups.
   */
  audience: Audience;
  /** A panel study's estimate and reward, frozen with it (`panelTerms`, D-046); none on any other study. */
  estimate?: { seconds_per_task: number };
  reward?: { per_task_minor: number; currency: 'TRY' };
  responses_per_task: number;
  response_mode: ResponseMode;
  grouping?: Grouping;
  /** The seed of the task order (and of the deal, unless `grouping.seed` says otherwise). */
  seed: string;
};

export type Audience = { kind: 'internal' } | { kind: 'panel'; panel: string } | { kind: 'link' };

export type StudyProblemCode =
  | SliceProblemCode
  | FormProblemCode
  /** Found by the database, not here: no such dataset or slice in the organization. */
  | 'not_found'
  /** A slice named by the spec exists but is still a draft. */
  | 'not_frozen';
export type StudyProblem = { code: StudyProblemCode; at: string };
export type SpecResult = { ok: true; spec: StudySpec } | { ok: false; problems: StudyProblem[] };

const DATASET_SLUG = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;
const FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
/** The ends a name may not have. Written out, so the database checks the very same characters. */
const LOOSE_ENDS = /^[ \t\n\r]|[ \t\n\r]$/;

function custom(ctx: z.RefinementCtx, code: StudyProblemCode, path: (string | number)[] = []): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, params: { code } });
}

/** Characters, not UTF-16 units: what the database's `length` counts. */
const chars = (value: string) => [...value].length;

/** A name a person writes: 1 to `max` characters, no space at either end. */
const name = (max: number) =>
  z.string().superRefine((value, ctx) => {
    if (value === '') custom(ctx, 'missing');
    else if (chars(value) > max) custom(ctx, 'too_long');
    else if (LOOSE_ENDS.test(value)) custom(ctx, 'bad_value');
  });

/** Text that only has to exist: 1 to `max` characters. */
const word = (max: number) =>
  z.string().superRefine((value, ctx) => {
    if (value === '') custom(ctx, 'missing');
    else if (chars(value) > max) custom(ctx, 'too_long');
  });

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const slice = z.unknown().superRefine((value, ctx) => {
  if (value === undefined) return custom(ctx, 'missing');
  if (typeof value === 'string') {
    if (value === '') custom(ctx, 'missing');
    else if (chars(value) > SPEC_LIMITS.sliceNameLength) custom(ctx, 'too_long');
    return;
  }
  if (!object(value)) return custom(ctx, 'wrong_type');
  const parsed = parseSliceDefinition(value);
  if (!parsed.ok) for (const problem of parsed.problems) custom(ctx, problem.code, problem.at === '' ? [] : problem.at.split('.'));
});

const pairing = z
  .object({
    compare: z.array(word(SPEC_LIMITS.variantLength)).min(COMPARE_LIMITS.min).max(COMPARE_LIMITS.max).optional(),
    all_pairs: z.literal(true).optional(),
    hidden_reference: word(SPEC_LIMITS.variantLength).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Exactly one way of pairing.
    if ((value.compare === undefined) === (value.all_pairs === undefined)) custom(ctx, value.compare === undefined ? 'missing' : 'bad_value', ['compare']);
    // The hidden reference is one of the items shown: one of the named variants.
    if (value.hidden_reference !== undefined && !value.compare?.includes(value.hidden_reference)) custom(ctx, 'bad_value', ['hidden_reference']);
    // A variant meets the others once: named twice, it would meet itself.
    value.compare?.forEach((variant, index) => {
      if (value.compare?.indexOf(variant) !== index) custom(ctx, 'duplicate', ['compare', index]);
    });
  });

const grouping = z
  .object({
    size: z.number().int().min(1).max(SPEC_LIMITS.groupSize),
    seed: word(SPEC_LIMITS.seedLength).optional(),
    balance_by: z
      .array(z.string().regex(FIELD_KEY))
      .min(1)
      .max(SPEC_LIMITS.balanceBy)
      .superRefine((keys, ctx) => {
        keys.forEach((key, index) => {
          if (keys.indexOf(key) !== index) custom(ctx, 'duplicate', [index]);
        });
      })
      .optional(),
  })
  .strict();

const schema = z
  .object({
    name: name(SPEC_LIMITS.nameLength),
    language: z.enum(LOCALES).default('tr'),
    dataset: z.string().regex(DATASET_SLUG),
    slice,
    form: z.record(z.unknown()),
    pairing: pairing.optional(),
    audience: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('internal') }).strict(),
        z.object({ kind: z.literal('panel'), panel: z.string().regex(DATASET_SLUG) }).strict(),
        z.object({ kind: z.literal('link') }).strict(),
      ])
      .default({ kind: 'internal' }),
    estimate: z.object({ seconds_per_task: z.number().int().min(1).max(SPEC_LIMITS.secondsPerTask) }).strict().optional(),
    reward: z.object({ per_task_minor: z.number().int().min(1).max(SPEC_LIMITS.rewardMinor), currency: z.literal('TRY') }).strict().optional(),
    responses_per_task: z.number().int().min(1).max(SPEC_LIMITS.responsesPerTask).default(1),
    response_mode: z.enum(RESPONSE_MODES).default('independent'),
    grouping: grouping.optional(),
    // No seed is the empty seed: still one fixed order. (A default would be checked as a seed, and refused as empty.)
    seed: word(SPEC_LIMITS.seedLength)
      .optional()
      .transform((value) => value ?? ''),
  })
  .strict()
  .superRefine((spec, ctx) => {
    // One live decision per task: there is no second reviewer to ask.
    if (spec.response_mode === 'shared' && spec.responses_per_task !== 1) custom(ctx, 'bad_value', ['responses_per_task']);
    // A panel study is a queue of independent answers: no groups to hold, no shared decision, so a panel's people never
    // meet each other on the board (D-046).
    if (spec.audience.kind !== 'internal' && (spec.grouping !== undefined || spec.response_mode === 'shared')) custom(ctx, 'bad_value', ['audience']);
    // A reward is paid by a panel study only; the database asks a panel study for one (`withPanelTerms` writes it). A
    // study open to a link freezes its estimate too, to tell a visitor how long it takes.
    if (spec.audience.kind !== 'panel' && spec.reward !== undefined) custom(ctx, 'bad_value', ['reward']);
    if (spec.audience.kind === 'internal' && spec.estimate !== undefined) custom(ctx, 'bad_value', ['estimate']);
  });

function problemOf(issue: z.ZodIssue): StudyProblem {
  let path = issue.path;
  let code: StudyProblemCode = 'bad_value';
  switch (issue.code) {
    case 'custom':
      code = (issue.params as { code?: StudyProblemCode } | undefined)?.code ?? 'bad_value';
      break;
    case 'invalid_type':
      code = issue.received === 'undefined' ? 'missing' : 'wrong_type';
      break;
    case 'invalid_literal':
      code = issue.received === undefined ? 'missing' : 'bad_value';
      break;
    case 'too_big':
      code = issue.type === 'array' ? 'too_many' : 'bad_value';
      break;
    case 'too_small':
      code = issue.type === 'array' ? 'too_few' : 'bad_value';
      break;
    case 'unrecognized_keys':
      code = 'unknown_key';
      path = [...path, issue.keys[0] ?? ''];
      break;
    default:
      break;
  }
  return { code, at: path.join('.') };
}

/** Checks a spec's shape and fills in its defaults. The form is only checked to be an object: `validateSpec` resolves it. */
export function parseSpec(input: unknown): SpecResult {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, spec: parsed.data as StudySpec };
  const seen = new Set<string>();
  const problems: StudyProblem[] = [];
  for (const issue of parsed.error.issues) {
    const problem = problemOf(issue);
    const id = `${problem.code}@${problem.at}`;
    if (!seen.has(id)) problems.push(problem);
    seen.add(id);
  }
  return { ok: false, problems };
}
