/**
 * The other way round from `resolveForm` (docs/product/studies.md, "Spec"): the shortest `form` a study spec can write
 * that resolves, in the study's language, to a given form. The study editor keeps a full form while a person edits it
 * and writes this into the spec, so the spec stays the readable document of `studies.md` (a preset and what differs
 * from it) and pasting it into a new study gives the same form back.
 *
 * - Only what differs from the preset in that language is written: a form nobody changed is `{ preset }`.
 * - Own questions are written by position, each with the fields that differ from the preset's question it merges onto
 *   (an added criterion merges onto the last one); companions with their `type` and what differs from the default.
 * - When overrides cannot say it (a preset field removed, a reference dropped), the full definition is written instead,
 *   which `resolveForm` takes as it is. A form that breaks a rule is written as overrides all the same: its problems
 *   then point at the same questions they would in the full form.
 */
import type { Locale } from '../locale';
import { COMPANIONS, PRESETS, buildQuestion, ownCount, presetForm } from '../forms/presets';
import { checkForm, resolveForm } from '../forms/resolve';
import type { FormDefinition, Question } from '../forms/schema';

/** Equal as JSON documents: the same keys with equal values, in any order; `undefined` is a missing key. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => sameJson(value, b[index]));
  const left = Object.entries(a).filter(([, value]) => value !== undefined);
  const right = Object.entries(b).filter(([, value]) => value !== undefined);
  if (left.length !== right.length) return false;
  const other = b as Record<string, unknown>;
  return left.every(([key, value]) => key in other && sameJson(value, other[key]));
}

/** The fields of `question` that differ from `base`, as an override entry. */
function difference(question: Question, base: Question): Record<string, unknown> {
  const entry: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(question)) {
    if (value !== undefined && !sameJson(value, (base as Record<string, unknown>)[key])) entry[key] = value;
  }
  return entry;
}

export function formOverrides(form: FormDefinition, { locale }: { locale: Locale }): Record<string, unknown> {
  const preset = PRESETS[form.preset];
  const usual = presetForm(form.preset, { locale, layout: form.layout });
  const base = presetForm(form.preset, { locale, layout: form.layout, ...(form.size !== undefined ? { size: form.size } : {}) });
  const out: Record<string, unknown> = { preset: form.preset };
  if (form.layout !== preset.layouts[0]) out.layout = form.layout;
  // A set's number of items, when it is not the preset's own (a spec's pairing may also say it, `validateSpec`).
  if (form.size !== undefined && form.size !== usual.size) out.size = form.size;
  if (form.reference && !sameJson(form.reference, base.reference)) out.reference = form.reference;
  if (!sameJson(form.show, base.show)) out.show = form.show;
  if (!sameJson(form.behaviour, base.behaviour)) out.behaviour = form.behaviour;

  const own = ownCount(form);
  const ownEntries = form.questions.slice(0, own).map((question, index) => difference(question, base.questions[Math.min(index, base.questions.length - 1)] as Question));
  const changed = own !== base.questions.length || ownEntries.some((entry) => Object.keys(entry).length > 0);
  const companionEntries = form.questions.slice(own).map((question) => {
    const kind = question.type === 'multi' ? 'tags' : 'comment';
    const fallback = { ...buildQuestion(COMPANIONS[kind], locale), required: false } as Question;
    return { type: question.type, ...difference(question, question.type === fallback.type ? fallback : question) };
  });
  const questions = [...(changed ? ownEntries : []), ...companionEntries];
  if (questions.length > 0) out.questions = questions;

  // Proof, not hope: the overrides must give this very form back. A form that breaks a rule cannot be compared, and
  // its overrides keep its problems where they are.
  const back = resolveForm(out, { locale });
  if (back.ok ? sameJson(back.form, form) : !checkForm(form).ok) return out;
  return { ...form };
}
