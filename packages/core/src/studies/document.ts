/**
 * A study spec as a document a person copies and pastes (docs/product/studies.md, "Spec"): the console's "copy as spec"
 * writes it, and a new study can start from one pasted back. The text is JSON, keys in the order `studies.md` lists
 * them, so two copies of the same study read the same.
 */
import type { Locale } from '../locale';
import type { StudyProblem } from './spec';

/** The keys of a spec in the order the document is written; keys the schema does not know follow in their own order. */
export const SPEC_KEY_ORDER = ['name', 'language', 'dataset', 'slice', 'form', 'pairing', 'audience', 'estimate', 'reward', 'responses_per_task', 'response_mode', 'grouping', 'seed'] as const;

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The same spec with its keys in document order. */
export function orderSpec(spec: Record<string, unknown>): Record<string, unknown> {
  const ordered: Record<string, unknown> = {};
  for (const key of SPEC_KEY_ORDER) if (spec[key] !== undefined) ordered[key] = spec[key];
  for (const [key, value] of Object.entries(spec)) if (!(key in ordered) && value !== undefined) ordered[key] = value;
  return ordered;
}

/** The spec as the text "copy as spec" puts on the clipboard. */
export function specText(spec: Record<string, unknown>): string {
  return `${JSON.stringify(orderSpec(spec), null, 2)}\n`;
}

export type SpecTextResult = { ok: true; spec: Record<string, unknown> } | { ok: false; reason: 'empty' | 'not_json' | 'not_object' };

/** Reads a pasted spec. Only its being a JSON object is checked here; `validateSpec` says what is wrong with it. */
export function readSpecText(text: string): SpecTextResult {
  if (text.trim() === '') return { ok: false, reason: 'empty' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not_json' };
  }
  return object(value) ? { ok: true, spec: value } : { ok: false, reason: 'not_object' };
}

/**
 * The spec a new study starts from: every item of a dataset, a plain rating, the organization's own people, one
 * answer per task, and a seed (the day it was made) so that pasting the spec again deals the same way.
 */
export function startingSpec({ dataset, language, seed }: { dataset: string; language: Locale; seed: string }): Record<string, unknown> {
  return {
    name: '',
    language,
    dataset,
    slice: {},
    form: { preset: 'rating' },
    audience: { kind: 'internal' },
    responses_per_task: 1,
    response_mode: 'independent',
    seed,
  };
}

/** The problems at a key or under it (`form` takes `form.questions.0.label`), for the part of the editor that shows it. */
export function problemsUnder(problems: readonly StudyProblem[], at: string): StudyProblem[] {
  return problems.filter((problem) => problem.at === at || problem.at.startsWith(`${at}.`));
}
