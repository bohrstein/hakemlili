/**
 * `validateSpec`: everything that can be said about a study spec without the data. The shape (`parseSpec`), the form
 * resolved in the study's language (`resolveForm`), and the rules between them. What depends on the data (how many
 * items and tasks, cases missing a partner, hidden fields shown, blind paths) the database answers
 * (`console_study_validate`), and `studyMinutes` turns its counts into time.
 */
import { estimateSeconds } from '../forms/estimate';
import { PRESETS } from '../forms/presets';
import { resolveForm } from '../forms/resolve';
import type { FormDefinition } from '../forms/schema';
import { isLocale } from '../locale';
import { parseSpec, type StudyProblem, type StudySpec } from './spec';

export type StudyCheck = { ok: true; spec: StudySpec; form: FormDefinition } | { ok: false; problems: StudyProblem[] };

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The rules between a spec and its resolved form: a pair needs a pairing of two (or every two), a set the variants it
 * shows, as many as its size, and a single layout has no pairing. A hidden reference belongs to a set whose items are
 * each scored (`multi_slider`): nothing else reads its answers against one item.
 */
export function layoutProblems(spec: Pick<StudySpec, 'pairing'>, form: Pick<FormDefinition, 'layout' | 'size' | 'questions'>): StudyProblem[] {
  const compare = spec.pairing && 'compare' in spec.pairing ? spec.pairing.compare : null;
  const hidden = spec.pairing && 'compare' in spec.pairing && spec.pairing.hidden_reference !== undefined;
  if (hidden && (form.layout !== 'set' || !form.questions.some((question) => question.type === 'multi_slider'))) return [{ code: 'bad_value', at: 'pairing.hidden_reference' }];
  if (form.layout === 'single') return spec.pairing ? [{ code: 'bad_value', at: 'pairing' }] : [];
  if (!spec.pairing) return [{ code: 'missing', at: 'pairing' }];
  if (form.layout === 'pair') return compare && compare.length !== 2 ? [{ code: 'too_many', at: 'pairing.compare' }] : [];
  // A set shows named variants: "every two" is a pair's way.
  if (!compare) return [{ code: 'bad_value', at: 'pairing' }];
  if (compare.length !== form.size) return [{ code: compare.length < (form.size ?? 0) ? 'too_few' : 'too_many', at: 'pairing.compare' }];
  return [];
}

/**
 * A set's form may leave its size to the pairing: `form: { preset: best_of_n }` beside four compared variants is a set
 * of four. A form that names its size, or is written out in full, is taken as it is.
 */
function withSetSize(form: Record<string, unknown>, pairing: unknown): Record<string, unknown> {
  const preset = typeof form.preset === 'string' ? (PRESETS as Record<string, { layouts: readonly string[] } | undefined>)[form.preset] : undefined;
  const compare = object(pairing) && Array.isArray(pairing.compare) ? pairing.compare : null;
  if ('version' in form || 'size' in form || !preset?.layouts.includes('set') || !compare) return form;
  return { ...form, size: compare.length };
}

/** Checks a spec and resolves its form. Every problem is reported at once: the spec's, then the form's (`form.`...). */
export function validateSpec(input: unknown): StudyCheck {
  const parsed = parseSpec(input);
  const given = object(input) ? input : {};
  const language = isLocale(given.language) ? given.language : 'tr';
  const resolved = object(given.form) ? resolveForm(withSetSize(given.form, given.pairing), { locale: language }) : null;
  const formProblems: StudyProblem[] = resolved && !resolved.ok ? resolved.problems.map((p) => ({ code: p.code, at: p.at === '' ? 'form' : `form.${p.at}` })) : [];

  if (!parsed.ok || !resolved?.ok) return { ok: false, problems: [...(parsed.ok ? [] : parsed.problems), ...formProblems] };
  const problems = layoutProblems(parsed.spec, resolved.form);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, spec: parsed.spec, form: resolved.form };
}

/** Reviewer time for a study: every task answered `responses_per_task` times, at the form's estimate, in whole minutes. */
export function studyMinutes(form: FormDefinition, tasks: number, responsesPerTask: number): number {
  return Math.ceil((estimateSeconds(form) * tasks * responsesPerTask) / 60);
}
