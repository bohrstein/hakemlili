/**
 * One line of a manifest (JSON Lines), checked against the item rules of `docs/product/content-model.md`.
 *
 * The zod schema is the source of truth for what an item is. A failing line is reported as its first problem only: a
 * stable `code` and a dotted `at` (`output.0.path`), never the library's message, so the console can translate it.
 * Rules that zod cannot say on its own are custom issues carrying `params.code`, so the mapping is explicit.
 */
import { z } from 'zod';
import { parseStoragePath } from '../storageKey';

export const MANIFEST_LIMITS = {
  idLength: 200,
  caseLength: 200,
  variantLength: 100,
  roleLength: 40,
  textLength: 20_000,
  partsPerSlot: 32,
  fields: 100,
  fieldKeyLength: 64,
  fieldStringLength: 2_000,
  listLength: 100,
  lineBytes: 524_288,
  /** The whole manifest: 256 MiB, some 600,000 lines of a typical item. */
  fileBytes: 268_435_456,
} as const;

export type Modality = 'text' | 'image' | 'audio' | 'video';
export type TextFormat = 'plain' | 'markdown' | 'code';
export type Scalar = string | number | boolean | null;
export type FieldValue = Scalar | Scalar[];
export type ManifestPart =
  | { type: 'image' | 'audio' | 'video'; path: string; mime?: string }
  | { type: 'text'; text: string; format?: TextFormat }
  | { type: 'text'; path: string; format?: TextFormat };
export type ManifestInput = ManifestPart & { role: string };
export type ManifestItem = {
  id: string;
  case?: string;
  variant?: string;
  output: ManifestPart[];
  inputs: ManifestInput[];
  fields: Record<string, FieldValue>;
};

export type ProblemCode =
  | 'encoding'
  | 'json'
  | 'not_an_object'
  | 'line_too_long'
  | 'unknown_key'
  | 'missing'
  | 'wrong_type'
  | 'bad_path'
  | 'too_long'
  | 'bad_value'
  | 'duplicate_id';

export const PROBLEM_CODES: readonly ProblemCode[] = [
  'encoding',
  'json',
  'not_an_object',
  'line_too_long',
  'unknown_key',
  'missing',
  'wrong_type',
  'bad_path',
  'too_long',
  'bad_value',
  'duplicate_id',
];

export type LineProblem = { line: number; code: ProblemCode; at?: string };
export type ParsedLine = { line: number; item: ManifestItem } | { line: number; problem: LineProblem };

const ROLE = /^[a-z][a-z0-9_]{0,39}$/;
const MIME = /^(image|audio|video|text)\/[A-Za-z0-9.+-]+$/;
const FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const MEDIA_TYPES = ['image', 'audio', 'video'];
const MEDIA_KEYS = new Set(['type', 'path', 'mime', 'role']);
const TEXT_KEYS = new Set(['type', 'text', 'path', 'format', 'role']);

function custom(ctx: z.RefinementCtx, code: ProblemCode, path: (string | number)[] = []): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: code, path, params: { code } });
}

/** A label: 1..max characters, not blank, kept exactly as given. */
function label(max: number) {
  return z
    .string()
    .max(max)
    .superRefine((value, ctx) => {
      if (value.trim() === '') custom(ctx, 'bad_value');
    });
}

function part(withRole: boolean) {
  const shape = {
    // Anything may arrive here; the refinement below tells "missing" from "not one of the four".
    type: z.unknown(),
    path: z.string().optional(),
    mime: z.string().regex(MIME).optional(),
    text: z.string().max(MANIFEST_LIMITS.textLength).optional(),
    format: z.enum(['plain', 'markdown', 'code']).optional(),
  };
  const object = withRole ? z.object({ ...shape, role: z.string().regex(ROLE) }) : z.object(shape);
  return object.strict().superRefine((value, ctx) => {
    const type = value.type;
    if (type === undefined) return custom(ctx, 'missing', ['type']);
    if (type !== 'text' && !(typeof type === 'string' && MEDIA_TYPES.includes(type))) {
      return custom(ctx, 'bad_value', ['type']);
    }
    const allowed = type === 'text' ? TEXT_KEYS : MEDIA_KEYS;
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) return custom(ctx, 'unknown_key', [key]);
    }
    if (type !== 'text') {
      if (value.path === undefined) return custom(ctx, 'missing', ['path']);
    } else if ((value.text === undefined) === (value.path === undefined)) {
      return custom(ctx, 'bad_value');
    }
    if (value.path !== undefined && !parseStoragePath(value.path)) return custom(ctx, 'bad_path', ['path']);
  });
}

function scalarProblem(value: unknown): ProblemCode | null {
  if (typeof value === 'string') return value.length > MANIFEST_LIMITS.fieldStringLength ? 'too_long' : null;
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'bad_value';
  return typeof value === 'boolean' || value === null ? null : 'bad_value';
}

const fieldValue = z.unknown().superRefine((value, ctx) => {
  if (Array.isArray(value)) {
    if (value.length > MANIFEST_LIMITS.listLength) return custom(ctx, 'bad_value');
    for (let i = 0; i < value.length; i++) {
      const code = scalarProblem(value[i]);
      if (code) return custom(ctx, code, [i]);
    }
    return;
  }
  const code = scalarProblem(value);
  if (code) custom(ctx, code);
});

const fieldKey = z.string().superRefine((key, ctx) => {
  if (!FIELD_KEY.test(key)) custom(ctx, 'bad_value');
});

const fields = z.record(fieldKey, fieldValue).superRefine((value, ctx) => {
  if (Object.keys(value).length > MANIFEST_LIMITS.fields) custom(ctx, 'bad_value');
});

const itemSchema = z
  .object({
    id: label(MANIFEST_LIMITS.idLength),
    case: label(MANIFEST_LIMITS.caseLength).optional(),
    variant: label(MANIFEST_LIMITS.variantLength).optional(),
    output: z.array(part(false)).max(MANIFEST_LIMITS.partsPerSlot).default([]),
    inputs: z.array(part(true)).max(MANIFEST_LIMITS.partsPerSlot).default([]),
    fields: fields.default({}),
  })
  .strict();

// The inferred type is looser than the contract (parts are a union there); the rules above are what guarantee it.
export const manifestItemSchema = itemSchema as unknown as z.ZodType<ManifestItem, z.ZodTypeDef, unknown>;

function problemOf(issue: z.ZodIssue): { code: ProblemCode; at?: string } {
  let path = issue.path;
  let code: ProblemCode = 'bad_value';
  switch (issue.code) {
    case 'custom': {
      const given = (issue.params as { code?: ProblemCode } | undefined)?.code;
      code = given ?? 'bad_value';
      break;
    }
    case 'invalid_type':
      code = issue.received === 'undefined' ? 'missing' : 'wrong_type';
      break;
    case 'too_big':
      code = issue.type === 'string' ? 'too_long' : 'bad_value';
      break;
    case 'unrecognized_keys':
      code = 'unknown_key';
      path = [...path, issue.keys[0] ?? ''];
      break;
    default:
      break;
  }
  return path.length === 0 ? { code } : { code, at: path.join('.') };
}

/** One line of text (no newline; a trailing \r is removed), already decoded. */
export function parseManifestLine(text: string, line: number): ParsedLine {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { line, problem: { line, code: 'json' } };
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { line, problem: { line, code: 'not_an_object' } };
  }
  const result = manifestItemSchema.safeParse(json);
  if (result.success) return { line, item: result.data };
  const first = result.error.issues[0];
  return { line, problem: { line, ...(first ? problemOf(first) : { code: 'bad_value' as const }) } };
}
