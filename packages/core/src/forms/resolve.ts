/**
 * A study's `form` (docs/product/studies.md, "Spec"): a preset key with overrides, or a full definition. Either way the
 * answer is a full `FormDefinition` that passed the shape check and the preset's rules, or the problems.
 *
 * Overrides, as a company writes them:
 *
 *   form: { preset: ab_tie, questions: [{ key: better, label: "Which one is the better ad?" }] }
 *
 * - `questions` are matched to the preset's own questions by position, so a key may be renamed. An entry replaces the
 *   fields it names and keeps the rest of the preset's question; `options`, when given, replace the options whole.
 * - In a preset with criteria (rubric, checklist, A/B per criterion) the entries are the criteria: fewer removes some,
 *   more adds some shaped like the last one (each needs its own key).
 * - An entry of type `multi` or `text` that the preset does not use is a companion: a tags or a comment question added
 *   after the preset's own, optional unless it says otherwise.
 * - `layout`, `reference`, `show` and `behaviour` replace the preset's. `size` is a set's number of items; the preset's
 *   own questions are then made for that many.
 *
 * Problems point into the resolved form (own questions first, then companions), which is what the editor shows.
 */
import { z } from 'zod';
import type { Locale } from '../locale';
import { keymap } from './keymap';
import { COMPANIONS, PRESETS, buildQuestion, checkPreset, presetForm } from './presets';
import { PRESET_KEYS, parseForm, type FormProblem, type FormResult, type Layout, type QuestionType } from './schema';

const envelope = z
  .object({
    preset: z.enum(PRESET_KEYS),
    layout: z.unknown().optional(),
    size: z.unknown().optional(),
    reference: z.unknown().optional(),
    show: z.unknown().optional(),
    behaviour: z.unknown().optional(),
    questions: z.array(z.record(z.unknown())).optional(),
  })
  .strict();

const COMPANION_OF: Partial<Record<QuestionType, keyof typeof COMPANIONS>> = { multi: 'tags', text: 'comment' };

function envelopeProblems(error: z.ZodError): FormProblem[] {
  return error.issues.map((issue) => {
    if (issue.code === 'unrecognized_keys') return { code: 'unknown_key', at: [...issue.path, issue.keys[0] ?? ''].join('.') };
    if (issue.code === 'invalid_type') return { code: issue.received === 'undefined' ? 'missing' : 'wrong_type', at: issue.path.join('.') };
    return { code: 'bad_value', at: issue.path.join('.') };
  });
}

/** Checks a form already written out in full: its shape, its preset's rules, and that every answer gets a key. */
export function checkForm(input: unknown): FormResult {
  const parsed = parseForm(input);
  if (!parsed.ok) return parsed;
  const keys = keymap(parsed.form);
  const problems = [...checkPreset(parsed.form), ...(keys.ok ? [] : keys.problems)];
  return problems.length > 0 ? { ok: false, problems } : parsed;
}

/** A study's form, from a preset with overrides or from a full definition (one with `version`). */
export function resolveForm(input: unknown, { locale }: { locale: Locale }): FormResult {
  if (typeof input === 'object' && input !== null && 'version' in input) return checkForm(input);

  const read = envelope.safeParse(input);
  if (!read.success) return { ok: false, problems: envelopeProblems(read.error) };
  const given = read.data;
  const preset = PRESETS[given.preset];
  const layout = (typeof given.layout === 'string' ? given.layout : undefined) as Layout | undefined;
  if (given.layout !== undefined && !(layout && preset.layouts.includes(layout))) return { ok: false, problems: [{ code: 'fixed_by_preset', at: 'layout' }] };
  // How many items a set shows: only a set preset has a number, inside the preset's own range.
  const sets = preset.layouts.includes('set');
  if (given.size !== undefined && (!sets || typeof given.size !== 'number' || !Number.isInteger(given.size) || (preset.sizes && (given.size < preset.sizes.min || given.size > preset.sizes.max)))) {
    return { ok: false, problems: [{ code: sets ? 'bad_value' : 'fixed_by_preset', at: 'size' }] };
  }
  const size = typeof given.size === 'number' ? given.size : undefined;
  const base = presetForm(given.preset, { locale, ...(layout ? { layout } : {}), ...(size !== undefined ? { size } : {}) });

  const own: Record<string, unknown>[] = [];
  const companions: Record<string, unknown>[] = [];
  for (const entry of given.questions ?? []) {
    const type = entry.type as QuestionType | undefined;
    if (type !== undefined && type !== preset.own.type && COMPANION_OF[type]) companions.push(entry);
    else own.push(entry);
  }

  // A preset fixes the type of its own questions: say so, instead of the noise a merge onto another shape would make.
  const retyped = own.flatMap((entry, index) => (entry.type !== undefined && entry.type !== preset.own.type ? [index] : []));
  if (retyped.length > 0) return { ok: false, problems: retyped.map((index) => ({ code: 'fixed_by_preset', at: `questions.${index}.type` })) };

  const ownQuestions =
    own.length === 0
      ? base.questions
      : own.map((entry, index) => ({ ...(base.questions[Math.min(index, base.questions.length - 1)] as object), ...entry }));
  const companionQuestions = companions.map((entry) => {
    const kind = COMPANION_OF[entry.type as QuestionType] as keyof typeof COMPANIONS;
    return { ...buildQuestion(COMPANIONS[kind], locale), required: false, ...entry };
  });

  return checkForm({
    version: 1,
    preset: given.preset,
    layout: given.layout ?? base.layout,
    ...(base.size !== undefined ? { size: base.size } : {}),
    ...(given.reference !== undefined ? { reference: given.reference } : base.reference ? { reference: base.reference } : {}),
    show: given.show ?? base.show,
    questions: [...ownQuestions, ...companionQuestions],
    behaviour: given.behaviour ?? base.behaviour,
  });
}
