/**
 * What a reviewer does on one task, as data (docs/product/forms.md, "Form definition"). This zod schema is the source
 * of truth for the shape of a form; the rules a preset adds on top are in `presets.ts`.
 *
 * A failing form is reported as a list of problems, each a stable `code` and a dotted `at` (`questions.1.options`),
 * never the library's message, so the study editor can say it in the reader's language and point at the field.
 */
import { z } from 'zod';

export const FORM_LIMITS = {
  questions: 8,
  keyLength: 40,
  labelLength: 200,
  optionLabelLength: 80,
  /** Digits 1-9 answer a choice, so a choice has at most nine options. */
  choiceOptions: 9,
  /** Letters outside the nine reserved ones toggle a label (`FREE_LETTERS` in keymap.ts; a test keeps them equal). */
  multiOptions: 17,
  textLength: 10_000,
  defaultTextLength: 2_000,
  minViewMs: 60_000,
  roles: 32,
  fields: 100,
} as const;

/** The option keys that mean the items of a pair (docs/product/forms.md: stored against slots, never left or right). */
export const SLOT_KEYS = ['a', 'b', 'tie', 'both_bad'] as const;

/**
 * The slots of a task's items, in order: a pair has `a` and `b`, a set its first `size` (D-043). An answer names an item
 * by its slot, never by where it was shown: the order on screen is drawn per reviewer.
 */
export const ITEM_SLOTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export type ItemSlot = (typeof ITEM_SLOTS)[number];

/** How many items a set shows at once. Three at least (two is a pair), eight at most (a screen, and the digits). */
export const SET_SIZES = { min: 3, max: ITEM_SLOTS.length } as const;

/** The slots of a task of `size` items. */
export const itemSlots = (size: number): ItemSlot[] => ITEM_SLOTS.slice(0, size);

/**
 * The presets in code: Phase 1a's fourteen, and Phase 2's as they are built (D-042). The rest of `forms.md` wait for
 * their task (AGENTS.md, rule 11).
 */
export const PRESET_KEYS = [
  'binary',
  'classify',
  'tags',
  'rating',
  'rubric',
  'checklist',
  'comment',
  'real_or_generated',
  'ab',
  'ab_tie',
  'ab_graded',
  'ab_criteria',
  'ref_rating',
  'ref_closer',
  'slider',
  'best_of_n',
  'ranking',
  'best_worst',
  'multi_ref',
] as const;
export type PresetKey = (typeof PRESET_KEYS)[number];

export type Layout = 'single' | 'pair' | 'set';
export type Tone = 'good' | 'bad' | 'neutral';
export type Option = { key: string; label: string; tone?: Tone };
type Base = { key: string; label: string; required: boolean };
export type ChoiceQuestion = Base & { type: 'choice'; options: Option[] };
export type MultiQuestion = Base & { type: 'multi'; options: Option[]; allowCustom: boolean; min?: number; max?: number };
export type ScaleQuestion = Base & { type: 'scale'; min: 1; max: 5 | 7; minLabel?: string; maxLabel?: string };
export type TextQuestion = Base & { type: 'text'; maxLength: number; multiline: boolean };
/** A continuous score, 0 to 100 in whole numbers (docs/product/forms.md, "Answer types"). */
export type SliderQuestion = Base & { type: 'slider'; min: 0; max: 100; minLabel?: string; maxLabel?: string };
/** A set's items put in order, the best first. The answer names every item once, by its slot. A set's only. */
export type RankQuestion = Base & { type: 'rank' };
/** The best and the worst of a set's items: the answer is those two slots, in that order. A set's only. */
export type BestWorstQuestion = Base & { type: 'best_worst'; bestLabel: string; worstLabel: string };
/** A score for every item of a set, each 0 to 100: the answer is a number per slot. A set's only. */
export type MultiSliderQuestion = Base & { type: 'multi_slider'; min: 0; max: 100; minLabel?: string; maxLabel?: string };
export type Question = ChoiceQuestion | MultiQuestion | ScaleQuestion | TextQuestion | SliderQuestion | RankQuestion | BestWorstQuestion | MultiSliderQuestion;
export type QuestionType = Question['type'];

/** A question answered by naming a set's items in order: a ranking, or the best and the worst. */
export function namesItems(question: Pick<Question, 'type'>): question is RankQuestion | BestWorstQuestion {
  return question.type === 'rank' || question.type === 'best_worst';
}

/** How many items such an answer names: all of them for a ranking, two for the best and the worst. */
export function itemsNamed(question: Pick<Question, 'type'>, size: number): number {
  return question.type === 'rank' ? size : 2;
}

export type FormDefinition = {
  version: 1;
  preset: PresetKey;
  layout: Layout;
  /** A set only: how many items of one case a task shows. */
  size?: number;
  reference?: { role: string };
  show: { inputs: 'all' | 'none' | string[]; fields: string[] };
  questions: Question[];
  behaviour: { minViewMs: number; autoAdvance: boolean; allowSkip: boolean };
};

export type FormProblemCode =
  | 'missing'
  | 'wrong_type'
  | 'unknown_key'
  | 'bad_value'
  | 'too_long'
  | 'too_few'
  | 'too_many'
  | 'duplicate_key'
  | 'reserved_key'
  /** Something the preset fixes: the layout, a question's type, the option keys. */
  | 'fixed_by_preset'
  /** A multi label none of whose letters is free for a key (keymap.ts). */
  | 'key_conflict';

export type FormProblem = { code: FormProblemCode; at: string };
export type FormResult = { ok: true; form: FormDefinition } | { ok: false; problems: FormProblem[] };

const KEY = /^[a-z][a-z0-9_]*$/;
const ROLE = /^[a-z][a-z0-9_]{0,39}$/;
const FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;

function custom(ctx: z.RefinementCtx, code: FormProblemCode, path: (string | number)[] = []): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: code, path, params: { code } });
}

/** Text a person reads: not blank, at most `max` characters. */
const label = (max: number) =>
  z
    .string()
    .max(max)
    .superRefine((value, ctx) => {
      if (value.trim() === '') custom(ctx, 'missing');
    });

const key = z.string().max(FORM_LIMITS.keyLength).regex(KEY);

const option = z.object({ key, label: label(FORM_LIMITS.optionLabelLength), tone: z.enum(['good', 'bad', 'neutral']).optional() }).strict();

function uniqueKeys(values: readonly { key: string }[], ctx: z.RefinementCtx, field: string): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value.key)) custom(ctx, 'duplicate_key', [field, index, 'key']);
    seen.add(value.key);
  });
}

const base = { key, label: label(FORM_LIMITS.labelLength), required: z.boolean().default(true) };

const choice = z
  .object({ ...base, type: z.literal('choice'), options: z.array(option).min(2).max(FORM_LIMITS.choiceOptions) })
  .strict()
  .superRefine((value, ctx) => uniqueKeys(value.options, ctx, 'options'));

const multi = z
  .object({
    ...base,
    type: z.literal('multi'),
    options: z.array(option).max(FORM_LIMITS.multiOptions).default([]),
    allowCustom: z.boolean().default(false),
    min: z.number().int().min(0).optional(),
    max: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    uniqueKeys(value.options, ctx, 'options');
    if (value.options.length === 0 && !value.allowCustom) custom(ctx, 'too_few', ['options']);
    if (value.min !== undefined && value.max !== undefined && value.min > value.max) custom(ctx, 'bad_value', ['min']);
    // Without free tags, only the listed options can be picked.
    if (!value.allowCustom && value.max !== undefined && value.max > value.options.length) custom(ctx, 'bad_value', ['max']);
    if (!value.allowCustom && value.min !== undefined && value.min > value.options.length) custom(ctx, 'bad_value', ['min']);
  });

const scale = z
  .object({
    ...base,
    type: z.literal('scale'),
    min: z.literal(1).default(1),
    max: z.union([z.literal(5), z.literal(7)]),
    minLabel: label(FORM_LIMITS.optionLabelLength).optional(),
    maxLabel: label(FORM_LIMITS.optionLabelLength).optional(),
  })
  .strict();

const text = z
  .object({
    ...base,
    type: z.literal('text'),
    maxLength: z.number().int().min(1).max(FORM_LIMITS.textLength).default(FORM_LIMITS.defaultTextLength),
    multiline: z.boolean().default(true),
  })
  .strict();

/** The ends of a slider. They are the same in every form, so a mean of one study reads like a mean of another. */
export const SLIDER_RANGE = { min: 0, max: 100 } as const;

const slider = z
  .object({
    ...base,
    type: z.literal('slider'),
    min: z.literal(SLIDER_RANGE.min).default(SLIDER_RANGE.min),
    max: z.literal(SLIDER_RANGE.max).default(SLIDER_RANGE.max),
    minLabel: label(FORM_LIMITS.optionLabelLength).optional(),
    maxLabel: label(FORM_LIMITS.optionLabelLength).optional(),
  })
  .strict();

const rank = z.object({ ...base, type: z.literal('rank') }).strict();

const bestWorst = z
  .object({ ...base, type: z.literal('best_worst'), bestLabel: label(FORM_LIMITS.optionLabelLength), worstLabel: label(FORM_LIMITS.optionLabelLength) })
  .strict();

const multiSlider = z
  .object({
    ...base,
    type: z.literal('multi_slider'),
    min: z.literal(SLIDER_RANGE.min).default(SLIDER_RANGE.min),
    max: z.literal(SLIDER_RANGE.max).default(SLIDER_RANGE.max),
    minLabel: label(FORM_LIMITS.optionLabelLength).optional(),
    maxLabel: label(FORM_LIMITS.optionLabelLength).optional(),
  })
  .strict();

const TYPES = { choice, multi, scale, text, slider, rank, best_worst: bestWorst, multi_slider: multiSlider } as const;

/** One question: the `type` decides which shape applies, so a wrong field is reported against that shape. */
const question = z.unknown().transform((value, ctx) => {
  const type = (value as { type?: unknown } | null)?.type;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    custom(ctx, 'wrong_type');
    return z.NEVER;
  }
  if (type === undefined) {
    custom(ctx, 'missing', ['type']);
    return z.NEVER;
  }
  const schema = typeof type === 'string' ? TYPES[type as QuestionType] : undefined;
  if (!schema) {
    custom(ctx, 'bad_value', ['type']);
    return z.NEVER;
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) ctx.addIssue({ ...issue, path: [...issue.path] });
    return z.NEVER;
  }
  return parsed.data as Question;
});

const roles = z.array(z.string().regex(ROLE)).max(FORM_LIMITS.roles);

const formSchema = z
  .object({
    version: z.literal(1),
    preset: z.enum(PRESET_KEYS),
    layout: z.enum(['single', 'pair', 'set']),
    size: z.number().int().min(SET_SIZES.min).max(SET_SIZES.max).optional(),
    reference: z.object({ role: z.string().regex(ROLE) }).strict().optional(),
    show: z
      .object({
        inputs: z.union([z.literal('all'), z.literal('none'), roles]).default('all'),
        fields: z.array(z.string().regex(FIELD_KEY)).max(FORM_LIMITS.fields).default([]),
      })
      .strict()
      .default({}),
    questions: z.array(question).min(1).max(FORM_LIMITS.questions),
    behaviour: z
      .object({
        minViewMs: z.number().int().min(0).max(FORM_LIMITS.minViewMs).default(0),
        autoAdvance: z.boolean().default(true),
        allowSkip: z.boolean().default(false),
      })
      .strict()
      .default({}),
  })
  .strict()
  .superRefine((form, ctx) => {
    uniqueKeys(form.questions, ctx, 'questions');
    // A set says how many items it shows; nothing else has a size.
    if (form.layout === 'set' && form.size === undefined) custom(ctx, 'missing', ['size']);
    if (form.layout !== 'set' && form.size !== undefined) custom(ctx, 'bad_value', ['size']);
    const slots = new Set<string>(SLOT_KEYS);
    const items = new Set<string>(ITEM_SLOTS);
    form.questions.forEach((q, index) => {
      // Only a set has items to put in order, or to score one by one.
      if ((namesItems(q) || q.type === 'multi_slider') && form.layout !== 'set') custom(ctx, 'bad_value', ['questions', index, 'type']);
      if (q.type !== 'choice') return;
      const keys = q.options.map((o) => o.key);
      const slotKeys = keys.filter((k) => slots.has(k));
      if (form.layout === 'single') {
        // In a single layout there is no item a or b for these keys to mean.
        if (slotKeys.length > 0) custom(ctx, 'reserved_key', ['questions', index, 'options']);
      } else if (form.layout === 'set') {
        // In a set a choice either picks one of the items (every slot of the set, and nothing else) or is about
        // something else; a draw between several items is not an answer a set has.
        const itemKeys = keys.filter((k) => items.has(k));
        const wanted = itemSlots(form.size ?? 0);
        const exact = itemKeys.length === keys.length && keys.length === wanted.length && wanted.every((slot) => keys.includes(slot));
        if (keys.some((k) => k === 'tie' || k === 'both_bad') || (itemKeys.length > 0 && !exact)) custom(ctx, 'reserved_key', ['questions', index, 'options']);
      } else if (slotKeys.length > 0 && (slotKeys.length !== keys.length || !keys.includes('a') || !keys.includes('b'))) {
        // In a pair a choice either picks between the items (a and b, perhaps tie and both bad) or is about something
        // else entirely; mixing the two would make "a" mean two things.
        custom(ctx, 'reserved_key', ['questions', index, 'options']);
      }
    });
  });

function problemOf(issue: z.ZodIssue): FormProblem {
  let path = issue.path;
  let code: FormProblemCode = 'bad_value';
  switch (issue.code) {
    case 'custom':
      code = (issue.params as { code?: FormProblemCode } | undefined)?.code ?? 'bad_value';
      break;
    case 'invalid_type':
      code = issue.received === 'undefined' ? 'missing' : 'wrong_type';
      break;
    case 'invalid_literal':
      code = issue.received === undefined ? 'missing' : 'bad_value';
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

/** Checks the shape of a form and fills in its defaults. Preset rules are checked by `checkPreset`. */
export function parseForm(input: unknown): FormResult {
  const parsed = formSchema.safeParse(input);
  if (parsed.success) return { ok: true, form: parsed.data as FormDefinition };
  const seen = new Set<string>();
  const problems: FormProblem[] = [];
  for (const issue of parsed.error.issues) {
    const problem = problemOf(issue);
    const id = `${problem.code}@${problem.at}`;
    if (!seen.has(id)) problems.push(problem);
    seen.add(id);
  }
  return { ok: false, problems };
}
