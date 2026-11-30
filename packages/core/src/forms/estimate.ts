/**
 * What a form costs a reviewer, shown while the form is built (docs/product/forms.md, "Simplicity rules" 6, and
 * "Estimating time").
 *
 * The seconds are defaults for pricing before anything is measured. They are assumptions, written down in
 * `forms.md`: the timing baseline of the old Review Desk (`docs/plan/timing-baseline.md`, task P0-11) and, once a study
 * has 30 responses, its own median replace them.
 */
import { ownCount } from './presets';
import { SET_SIZES, itemsNamed, namesItems, type FormDefinition, type PresetKey, type Question } from './schema';

/**
 * Seconds for a preset's first own question, and for each further one (criteria). A pair shows two items, so it costs
 * more than the same question on one item. The A/B figure matches the worked example in `money.md` (30 s).
 */
export const PRESET_SECONDS: Record<PresetKey, { first: number; further: number; pair?: number; item?: number }> = {
  binary: { first: 15, further: 0 },
  classify: { first: 12, further: 0 },
  tags: { first: 15, further: 0 },
  rating: { first: 15, further: 0 },
  rubric: { first: 15, further: 8 },
  checklist: { first: 10, further: 4 },
  comment: { first: 30, further: 0 },
  real_or_generated: { first: 15, further: 0, pair: 25 },
  ab: { first: 30, further: 0 },
  ab_tie: { first: 30, further: 0 },
  ab_graded: { first: 35, further: 0 },
  ab_criteria: { first: 30, further: 8 },
  ref_rating: { first: 25, further: 0 },
  ref_closer: { first: 35, further: 0 },
  // A finer answer than five points takes a little longer to settle on.
  slider: { first: 18, further: 0 },
  // Three items to look at, and `item` seconds for each one more.
  best_of_n: { first: 35, further: 0, item: 8 },
  // Every item against every other: each one more costs more than it does when only the best is asked.
  ranking: { first: 45, further: 0, item: 12 },
  // The two ends of a set are found faster than its whole order.
  best_worst: { first: 40, further: 0, item: 8 },
  // Each item is listened to (or looked at) against the reference and given a number of its own.
  multi_ref: { first: 60, further: 0, item: 15 },
};

/** What a companion adds: little when it may be skipped, more when it must be answered. */
export const COMPANION_SECONDS = { multi: { optional: 3, required: 8 }, text: { optional: 5, required: 20 } } as const;

/** More questions than this get a warning in the editor (rule 6). */
export const MANY_QUESTIONS = 5;

/** Estimated seconds for one task of this form. */
export function estimateSeconds(form: FormDefinition): number {
  const preset = PRESET_SECONDS[form.preset];
  const own = ownCount(form);
  let seconds = (form.layout === 'pair' && preset.pair !== undefined ? preset.pair : preset.first) + Math.max(0, own - 1) * preset.further;
  if (form.layout === 'set' && preset.item !== undefined) seconds += Math.max(0, (form.size ?? SET_SIZES.min) - SET_SIZES.min) * preset.item;
  for (const question of form.questions.slice(own)) {
    if (question.type === 'multi' || question.type === 'text') seconds += COMPANION_SECONDS[question.type][question.required ? 'required' : 'optional'];
  }
  // Answers stay locked for minViewMs: a task never takes less, plus a moment to answer.
  return Math.max(seconds, Math.ceil(form.behaviour.minViewMs / 1000) + 2);
}

/** Keys pressed to answer one question the fastest way, typing not counted. */
function keysFor(question: Question, size: number): number {
  if (!question.required) return 0;
  switch (question.type) {
    case 'rank':
      // The last place is whoever is left, so a ranking of N takes N - 1 keys, then Enter confirms (D-049).
      return Math.max(itemsNamed(question, size) - 1, 1) + 1;
    case 'best_worst':
      // The two ends, then Enter confirms (D-049).
      return itemsNamed(question, size) + 1;
    case 'multi_slider':
      // Per item: an arrow puts its score at the middle, Enter goes to the next one; the last Enter is the submit.
      return 2 * size - 1;
    case 'choice':
    case 'scale':
    case 'slider':
      // A slider too: its first arrow puts it at its middle, which is an answer.
      return 1;
    case 'multi':
      return Math.max(question.min ?? 1, 1);
    case 'text':
      // Enter moves into the field, Ctrl+Enter leaves it; the words themselves are not keys.
      return 2;
  }
}

/**
 * Keys per task: the presses of the fastest complete answer, typing not counted. The answer to the last question
 * submits when it is a required choice or scale (rules 2 and 3); a ranking's or a best-worst's last key is the Enter that
 * confirms it (counted with the question), and it submits when it is last; otherwise one more key submits.
 */
export function keysPerTask(form: FormDefinition): number {
  const answers = form.questions.reduce((sum, question) => sum + keysFor(question, form.size ?? SET_SIZES.min), 0);
  const last = form.questions[form.questions.length - 1];
  const submitsItself = last !== undefined && last.required && (last.type === 'choice' || last.type === 'scale' || namesItems(last));
  return answers + (submitsItself ? 0 : 1);
}

export type FormWarning = 'many_questions' | 'nothing_required';

/** What the editor warns about without refusing the form. */
export function formWarnings(form: FormDefinition): FormWarning[] {
  const warnings: FormWarning[] = [];
  if (form.questions.length > MANY_QUESTIONS) warnings.push('many_questions');
  // A form where every question may be skipped lets a reviewer submit nothing.
  if (!form.questions.some((q) => q.required)) warnings.push('nothing_required');
  return warnings;
}
