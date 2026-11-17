/**
 * A slice: a subset of one dataset, written as a definition and then frozen (docs/product/studies.md, "Slice"). This
 * zod schema is the source of truth for the definition; the database checks the same rules in `0005_slices.sql`.
 */
import { z } from 'zod';

export const SLICE_LIMITS = {
  whereKeys: 20,
  valuesPerKey: 100,
  stringLength: 2_000,
  imports: 50,
  variants: 50,
  ids: 10_000,
  idLength: 200,
  sampleSize: 100_000,
  seedLength: 100,
} as const;

export type SliceScalar = string | number | boolean | null;

export type SliceDefinition = {
  /** Field equals the value, or one of the values; a list field matches when it holds one of them; null matches missing. */
  where?: Record<string, SliceScalar | SliceScalar[]>;
  /** Import labels ("parti"): items last written by an import of one of these labels. */
  imports?: string[];
  variants?: string[];
  /** Seeded: ranked by the case, so every variant gives the same cases; `perVariant` takes `size` from each variant. */
  sample?: { size: number; seed: string; perVariant?: boolean };
  /** An explicit list of item ids; when given, everything else is ignored. */
  ids?: string[];
};

export type SliceProblemCode = 'missing' | 'wrong_type' | 'unknown_key' | 'bad_value' | 'too_long' | 'too_many' | 'too_few' | 'duplicate';
export type SliceProblem = { code: SliceProblemCode; at: string };
export type SliceResult = { ok: true; definition: SliceDefinition } | { ok: false; problems: SliceProblem[] };

const FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const text = (max: number) => z.string().min(1).max(max);
const scalar = z.union([z.string().max(SLICE_LIMITS.stringLength), z.number().finite(), z.boolean(), z.null()]);
const unique = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z
    .array(item)
    .min(1)
    .max(max)
    .superRefine((values, ctx) => {
      const seen = new Set<string>();
      values.forEach((value, index) => {
        const id = JSON.stringify(value);
        if (seen.has(id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index], params: { code: 'duplicate' } });
        seen.add(id);
      });
    });

const schema = z
  .object({
    where: z
      .record(z.union([scalar, unique(scalar, SLICE_LIMITS.valuesPerKey)]))
      .superRefine((where, ctx) => {
        const keys = Object.keys(where);
        if (keys.length > SLICE_LIMITS.whereKeys) ctx.addIssue({ code: z.ZodIssueCode.custom, params: { code: 'too_many' } });
        for (const key of keys) if (!FIELD_KEY.test(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], params: { code: 'bad_value' } });
      })
      .optional(),
    imports: unique(text(80), SLICE_LIMITS.imports).optional(),
    variants: unique(text(100), SLICE_LIMITS.variants).optional(),
    sample: z
      .object({ size: z.number().int().min(1).max(SLICE_LIMITS.sampleSize), seed: text(SLICE_LIMITS.seedLength), perVariant: z.boolean().optional() })
      .strict()
      .optional(),
    ids: unique(text(SLICE_LIMITS.idLength), SLICE_LIMITS.ids).optional(),
  })
  .strict();

function problemOf(issue: z.ZodIssue): SliceProblem {
  let path = issue.path;
  let code: SliceProblemCode = 'bad_value';
  switch (issue.code) {
    case 'custom':
      code = (issue.params as { code?: SliceProblemCode } | undefined)?.code ?? 'bad_value';
      break;
    case 'invalid_type':
      code = issue.received === 'undefined' ? 'missing' : 'wrong_type';
      break;
    case 'invalid_union':
      code = 'wrong_type';
      break;
    case 'too_big':
      code = issue.type === 'string' ? 'too_long' : issue.type === 'array' ? 'too_many' : 'bad_value';
      break;
    case 'too_small':
      code = issue.type === 'array' ? 'too_few' : issue.type === 'string' ? 'missing' : 'bad_value';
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

export function parseSliceDefinition(input: unknown): SliceResult {
  const parsed = schema.safeParse(input ?? {});
  if (parsed.success) return { ok: true, definition: parsed.data as SliceDefinition };
  const seen = new Set<string>();
  const problems: SliceProblem[] = [];
  for (const issue of parsed.error.issues) {
    const problem = problemOf(issue);
    const id = `${problem.code}@${problem.at}`;
    if (!seen.has(id)) problems.push(problem);
    seen.add(id);
  }
  return { ok: false, problems };
}
