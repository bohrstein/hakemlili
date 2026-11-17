/**
 * The answers of one response, checked against its form (docs/product/forms.md, "Answer types"). The desk checks
 * before it sends and the database's `desk_submit` checks again; both use this rule.
 *
 * Answers are a map from question key to value: a choice is an option key, a multi is a list of option keys (and free
 * tags when the question allows them), a scale is an integer, a text is a string, a slider is a whole number from 0 to
 * 100 (0 is an answer, not a blank). A ranking is the set's slots in order, the best first, each once; a best-worst is
 * two slots, the best and then the worst. A score per item is a whole number from 0 to 100 for every slot of the set
 * (`{ a: 80, b: 35, c: 100 }`). A question left out is unanswered.
 */
import { normalizeTag } from '../tags';
import { itemSlots, itemsNamed, type FormDefinition, type Question } from './schema';

export type AnswerValue = string | number | string[] | Record<string, number>;
export type Answers = Record<string, AnswerValue>;

export type AnswerProblemCode =
  | 'unknown_question'
  | 'required'
  | 'wrong_type'
  | 'unknown_option'
  | 'out_of_range'
  | 'too_long'
  | 'too_few'
  | 'too_many'
  | 'duplicate';

export type AnswerProblem = { question: string; code: AnswerProblemCode };
export type AnswerResult = { ok: true; answers: Answers } | { ok: false; problems: AnswerProblem[] };

/** A free tag: the old Review Desk's rule (lower case, single spaces, at most 60 characters). */
const TAG_LENGTH = 60;

/** An answer that says nothing: the same as leaving the question out. */
function blank(value: unknown): boolean {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return true;
  // An empty list, and a score per item with no item scored.
  return Array.isArray(value) ? value.length === 0 : typeof value === 'object' && Object.keys(value).length === 0;
}

/** One answer, normalised, or the reason it is refused. `size` is how many items the task shows (a set's). */
function check(question: Question, value: unknown, size: number): { value: AnswerValue } | { code: AnswerProblemCode } {
  switch (question.type) {
    case 'multi_slider': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return { code: 'wrong_type' };
      const slots: readonly string[] = itemSlots(size);
      const given = value as Record<string, unknown>;
      if (Object.keys(given).some((slot) => !slots.includes(slot))) return { code: 'unknown_option' };
      const scores = Object.values(given);
      if (scores.some((score) => typeof score !== 'number' || !Number.isInteger(score))) return { code: 'wrong_type' };
      if ((scores as number[]).some((score) => score < question.min || score > question.max)) return { code: 'out_of_range' };
      // Every item of the set has its score.
      if (scores.length < slots.length) return { code: 'too_few' };
      return { value: Object.fromEntries(slots.map((slot) => [slot, given[slot] as number])) };
    }
    case 'rank':
    case 'best_worst': {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return { code: 'wrong_type' };
      const named = value as string[];
      const slots: readonly string[] = itemSlots(size);
      if (named.some((slot) => !slots.includes(slot))) return { code: 'unknown_option' };
      if (new Set(named).size !== named.length) return { code: 'duplicate' };
      const wanted = itemsNamed(question, size);
      if (named.length < wanted) return { code: 'too_few' };
      if (named.length > wanted) return { code: 'too_many' };
      return { value: named };
    }
    case 'choice': {
      if (typeof value !== 'string') return { code: 'wrong_type' };
      return question.options.some((o) => o.key === value) ? { value } : { code: 'unknown_option' };
    }
    case 'scale':
    case 'slider': {
      if (typeof value !== 'number' || !Number.isInteger(value)) return { code: 'wrong_type' };
      return value >= question.min && value <= question.max ? { value } : { code: 'out_of_range' };
    }
    case 'text': {
      if (typeof value !== 'string') return { code: 'wrong_type' };
      return value.length <= question.maxLength ? { value } : { code: 'too_long' };
    }
    case 'multi': {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return { code: 'wrong_type' };
      const keys = new Set(question.options.map((o) => o.key));
      const picked: string[] = [];
      for (const raw of value as string[]) {
        let entry = raw;
        if (!keys.has(raw)) {
          if (!question.allowCustom) return { code: 'unknown_option' };
          if (raw.trim().length > TAG_LENGTH) return { code: 'too_long' };
          entry = normalizeTag(raw);
          if (!entry) continue;
        }
        if (picked.includes(entry)) return { code: 'duplicate' };
        picked.push(entry);
      }
      if (question.min !== undefined && picked.length < question.min) return { code: 'too_few' };
      if (question.max !== undefined && picked.length > question.max) return { code: 'too_many' };
      return { value: picked };
    }
  }
}

/** Checks a response's answers. On success the answers come back normalised (free tags tidied, blanks left out). */
export function validateAnswers(form: FormDefinition, answers: unknown): AnswerResult {
  if (typeof answers !== 'object' || answers === null || Array.isArray(answers)) return { ok: false, problems: [{ question: '', code: 'wrong_type' }] };
  const given = answers as Record<string, unknown>;
  const problems: AnswerProblem[] = [];
  const known = new Set(form.questions.map((q) => q.key));
  for (const key of Object.keys(given)) if (!known.has(key)) problems.push({ question: key, code: 'unknown_question' });

  const clean: Answers = {};
  for (const question of form.questions) {
    const value = given[question.key];
    if (blank(value)) {
      if (question.required) problems.push({ question: question.key, code: 'required' });
      continue;
    }
    const result = check(question, value, form.size ?? 0);
    if ('code' in result) problems.push({ question: question.key, code: result.code });
    else if (!blank(result.value)) clean[question.key] = result.value;
    else if (question.required) problems.push({ question: question.key, code: 'required' });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, answers: clean };
}
