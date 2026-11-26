/**
 * The desk's keyboard, generated from the form (docs/product/forms.md, "Keyboard"). Nobody writes key handlers per
 * form: `keymap(form)` says which key answers what, and `keyToAction(event, context, map)` turns one key press into
 * one action. A form whose keys cannot all be given is not a form (rule 5 of "Simplicity rules").
 *
 * The keys, in the order they are decided:
 *
 * - Everywhere: Space play, R restart, M mute, Z zoom, U undo, ? help, Esc close; J and K next and previous task, with
 *   Shift J the next one not answered yet; I the inputs, G the board of groups, X the other item of a pair; 0 clears
 *   the focused answer;
 *   `,` `.` one frame back and forward, `[` `]` slower and faster. Kept from the old desks where they did not clash.
 * - A choice or a scale takes digits in option order (a scale: its value). With several questions the digits answer the
 *   focused one. In a pair the arrows answer a choice between the items: left a, right b, down tie, up both bad.
 *   In a single layout, and in a set (whose items are picked by their numbers), left and right move between tasks, as
 *   the old desk did.
 * - A ranking and a best-worst take the digits too: each names the item at that place, in the order pressed (the best
 *   first; a best-worst's second is the worst). A number already used does nothing; 0 starts over.
 * - A score per item takes both: a digit goes to the item at that place, the arrows move its score (as a slider's), and
 *   Enter goes on to the next item, then on from the question.
 * - A slider takes the left and right arrows while it is focused: by 1, with Shift by 10. In a single layout the arrows
 *   then leave the tasks to J and K; Enter goes on, as a slider has no last key of its own.
 * - A before/after handle on the stage, or a named target of a ranking (P2-16, which moves with them), takes `←` and `→`
 *   while it is focused (`handle` in the context): they answer nothing; every other key works as ever.
 * - A multi gives each label a letter of its own, taken from the label (or its key), never a reserved one.
 * - Enter: into a text question or a multi's free-tag field, or on to the next question. Ctrl (or Cmd) + Enter submits
 *   from anywhere. While typing only Esc and Ctrl (or Cmd) + Enter act.
 * - Letters work in either case and on the Turkish layout; `ı` and `İ` are never keys.
 */
import { SLOT_KEYS, itemSlots, type FormDefinition, type FormProblem, type Layout, type QuestionType } from './schema';

export type KeyInput = { key: string; shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean };

export type KeyContext = {
  /** The focus is in a text field: only Esc and Ctrl/Cmd + Enter act. */
  typing: boolean;
  /** An overlay that takes the keys: the help, or the inputs viewer. */
  overlay: 'help' | 'inputs' | null;
  /** The question digits and arrows answer; the first question when the desk has not moved the focus yet. */
  focused: string | null;
  /**
   * The focus is on a before/after handle (a slider of the picture's own) or a ranking's named target: `←` and `→` move
   * it and answer nothing, as in a text field, but every other key still works. Unset means false.
   */
  handle?: boolean;
};

export type GlobalAction =
  | 'nextTask'
  | 'prevTask'
  | 'nextOpen'
  | 'togglePlay'
  | 'restart'
  | 'mute'
  | 'zoom'
  | 'undo'
  | 'help'
  | 'escape'
  | 'inputs'
  | 'inputPrev'
  | 'inputNext'
  | 'board'
  | 'switch'
  | 'frameBack'
  | 'frameForward'
  | 'slower'
  | 'faster'
  | 'enter'
  | 'submit';

export type Action =
  | { kind: GlobalAction }
  | { kind: 'answer'; question: string; option: string }
  | { kind: 'score'; question: string; value: number }
  /** A slider moved by the keyboard: by `delta` from where it is. */
  | { kind: 'nudge'; question: string; delta: number }
  /** A score per item: the item at a place is the one the arrows score next (`option` is the place, as a slot letter). */
  | { kind: 'item'; question: string; option: string }
  /** A ranking or a best-worst: the item at a place is named next (`option` is the place, as a slot letter). */
  | { kind: 'pick'; question: string; option: string }
  | { kind: 'toggle'; question: string; option: string }
  | { kind: 'clear'; question: string };

/** Letters the desk keeps for itself, in every form. */
export const RESERVED_LETTERS: Readonly<Record<string, GlobalAction>> = {
  j: 'nextTask',
  k: 'prevTask',
  r: 'restart',
  m: 'mute',
  z: 'zoom',
  u: 'undo',
  i: 'inputs',
  g: 'board',
  // In a pair: hear (or see) the other item from the same moment. X is not a Turkish letter, so no label misses it.
  x: 'switch',
};

const SYMBOLS: Readonly<Record<string, GlobalAction>> = {
  ' ': 'togglePlay',
  '?': 'help',
  ',': 'frameBack',
  '.': 'frameForward',
  '[': 'slower',
  ']': 'faster',
  Enter: 'enter',
};

/** What the arrows move a slider by: plain, and with Shift. */
export const SLIDER_STEPS = { small: 1, large: 10 } as const;

/** In a pair, the arrows answer a choice between the items. */
export const PAIR_ARROWS: Readonly<Record<string, (typeof SLOT_KEYS)[number]>> = { ArrowLeft: 'a', ArrowRight: 'b', ArrowDown: 'tie', ArrowUp: 'both_bad' };

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz';
/** How many letters a multi can give out: the alphabet without the reserved ones. */
export const FREE_LETTERS = [...ALPHABET].filter((letter) => !(letter in RESERVED_LETTERS)).length;

/** A key as the desk shows and compares it: one lower-case letter, a digit, or a named key. */
export type Binding = { keys: string[]; option?: string; value?: number };
export type QuestionKeys = { question: string; type: QuestionType; bindings: Binding[] };
export type Keymap = { layout: Layout; questions: QuestionKeys[] };
export type KeymapResult = { ok: true; keymap: Keymap } | { ok: false; problems: FormProblem[] };

/** The Turkish letters that sit on keys of their own, folded to the Latin letter a label most likely means. */
const FOLD: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/**
 * One key press as a letter of the Latin alphabet, or null. Upper and lower case are the same letter. Lower-casing is
 * not locale-aware on purpose, so `I` is `i` as on every other layout, while `ı` stays `ı` and `İ` becomes `i` with a
 * combining dot: neither is in the alphabet, so neither is ever a key and a Turkish keyboard cannot reach a reserved
 * `i` by accident.
 */
export function letterOf(key: string): string | null {
  if (key.length !== 1) return null;
  const lower = key.toLowerCase();
  return ALPHABET.includes(lower) ? lower : null;
}

/** The letters a label suggests for its key, in order: its own letters (Turkish ones folded), then the option key's. */
function candidates(label: string, optionKey: string): string[] {
  const out: string[] = [];
  for (const char of `${label.toLocaleLowerCase('tr')}${optionKey}`) {
    if (char === 'ı') continue;
    const letter = FOLD[char] ?? char;
    if (ALPHABET.includes(letter) && !out.includes(letter)) out.push(letter);
  }
  return out;
}

/** The keymap of a form, or the options that cannot get a key. */
export function keymap(form: Pick<FormDefinition, 'layout' | 'questions' | 'size'>): KeymapResult {
  const problems: FormProblem[] = [];
  const taken = new Set<string>();
  const questions = form.questions.map((question, index): QuestionKeys => {
    switch (question.type) {
      case 'choice': {
        const slots = form.layout === 'pair' && question.options.every((o) => (SLOT_KEYS as readonly string[]).includes(o.key));
        const arrows = Object.fromEntries(Object.entries(PAIR_ARROWS).map(([arrow, slot]) => [slot, arrow]));
        return {
          question: question.key,
          type: 'choice',
          bindings: question.options.map((option, position) => ({
            option: option.key,
            keys: slots ? [arrows[option.key] as string, String(position + 1)] : [String(position + 1)],
          })),
        };
      }
      case 'scale':
        return {
          question: question.key,
          type: 'scale',
          bindings: Array.from({ length: question.max - question.min + 1 }, (_, i) => ({ value: question.min + i, keys: [String(question.min + i)] })),
        };
      case 'multi': {
        const bindings = question.options.map((option, position): Binding => {
          const letter = candidates(option.label, option.key).find((c) => !(c in RESERVED_LETTERS) && !taken.has(c));
          if (!letter) {
            problems.push({ code: 'key_conflict', at: `questions.${index}.options.${position}` });
            return { option: option.key, keys: [] };
          }
          taken.add(letter);
          return { option: option.key, keys: [letter] };
        });
        return { question: question.key, type: 'multi', bindings: question.allowCustom ? [...bindings, { keys: ['Enter'] }] : bindings };
      }
      case 'text':
        return { question: question.key, type: 'text', bindings: [{ keys: ['Enter'] }] };
      case 'slider':
        return { question: question.key, type: 'slider', bindings: [{ keys: ['ArrowLeft', 'ArrowRight'] }, { keys: ['Enter'] }] };
      case 'multi_slider':
        // A digit per place to go to an item, then the slider's own keys for its score.
        return {
          question: question.key,
          type: 'multi_slider',
          bindings: [...itemSlots(form.size ?? 0).map((slot, position): Binding => ({ option: slot, keys: [String(position + 1)] })), { keys: ['ArrowLeft', 'ArrowRight'] }, { keys: ['Enter'] }],
        };
      case 'rank':
      case 'best_worst':
        // One digit per place on screen; which item is there is the desk's to say (the order is drawn per reviewer).
        return { question: question.key, type: question.type, bindings: itemSlots(form.size ?? 0).map((slot, position) => ({ option: slot, keys: [String(position + 1)] })) };
    }
  });
  return problems.length > 0 ? { ok: false, problems } : { ok: true, keymap: { layout: form.layout, questions } };
}

/** One key press on the desk, as an action, or null when it means nothing here. */
export function keyToAction(event: KeyInput, context: KeyContext, map: Keymap): Action | null {
  const { key } = event;
  if (key === 'Escape') return { kind: 'escape' };
  // Ctrl (or Cmd) + Enter submits from anywhere: out of a text field, or after the last answer that does not submit.
  if (key === 'Enter' && (event.metaKey || event.ctrlKey)) return { kind: 'submit' };
  if (context.typing) return null;
  // The browser's and the system's own shortcuts are left alone.
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (context.overlay === 'help') return key === '?' ? { kind: 'help' } : null;
  if (context.overlay === 'inputs') {
    if (key === 'ArrowLeft') return { kind: 'inputPrev' };
    if (key === 'ArrowRight') return { kind: 'inputNext' };
    if (key === ' ') return { kind: 'togglePlay' };
    return letterOf(key) === 'i' ? { kind: 'escape' } : null;
  }

  const focused = map.questions.find((q) => q.question === context.focused) ?? map.questions[0];
  const symbol = SYMBOLS[key];
  if (symbol) return { kind: symbol };
  if (key === '0') return focused ? { kind: 'clear', question: focused.question } : null;

  // A focused before/after handle keeps the horizontal arrows for itself: they answer nothing and move no task.
  if (context.handle && (key === 'ArrowLeft' || key === 'ArrowRight')) return null;

  // A focused slider takes the horizontal arrows, in every layout.
  if ((focused?.type === 'slider' || focused?.type === 'multi_slider') && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    const step = event.shiftKey ? SLIDER_STEPS.large : SLIDER_STEPS.small;
    return { kind: 'nudge', question: focused.question, delta: key === 'ArrowRight' ? step : -step };
  }

  if (key in PAIR_ARROWS) {
    // Only a pair answers with the arrows: a set's items are picked by their numbers, so its arrows move as a single's.
    if (map.layout !== 'pair') {
      if (key === 'ArrowRight') return { kind: event.shiftKey ? 'nextOpen' : 'nextTask' };
      if (key === 'ArrowLeft') return { kind: 'prevTask' };
      return null;
    }
    const binding = focused?.bindings.find((b) => b.keys.includes(key));
    return focused && binding?.option ? { kind: 'answer', question: focused.question, option: binding.option } : null;
  }

  if (/^[1-9]$/.test(key)) {
    const binding = focused?.bindings.find((b) => b.keys.includes(key));
    if (!focused || !binding) return null;
    if (focused.type === 'scale' && binding.value !== undefined) return { kind: 'score', question: focused.question, value: binding.value };
    if (focused.type === 'choice' && binding.option) return { kind: 'answer', question: focused.question, option: binding.option };
    if ((focused.type === 'rank' || focused.type === 'best_worst') && binding.option) return { kind: 'pick', question: focused.question, option: binding.option };
    if (focused.type === 'multi_slider' && binding.option) return { kind: 'item', question: focused.question, option: binding.option };
    return null;
  }

  const letter = letterOf(key);
  if (!letter) return null;
  const reserved = RESERVED_LETTERS[letter];
  if (reserved) return { kind: reserved === 'nextTask' && event.shiftKey ? 'nextOpen' : reserved };
  // A form has at most one multi question (D-025), so a label's letter needs no focus.
  for (const question of map.questions) {
    if (question.type !== 'multi') continue;
    const binding = question.bindings.find((b) => b.keys.includes(letter));
    if (binding?.option) return { kind: 'toggle', question: question.question, option: binding.option };
  }
  return null;
}

/** What the board of groups does with a key (docs/product/studies.md, grouping). */
export type BoardAction = { kind: 'open'; group: number } | { kind: 'move'; delta: 1 | -1 } | { kind: 'enter' } | { kind: 'escape' };

/**
 * The board's keyboard: a letter opens its group (A the first, Z the 26th), the arrows move the selection, Enter
 * opens it. A group past the 26th is reached with the arrows.
 */
export function boardKey(event: KeyInput, { typing, groups }: { typing: boolean; groups: number }): BoardAction | null {
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.key === 'ArrowDown') return { kind: 'move', delta: 1 };
  if (event.key === 'ArrowUp') return { kind: 'move', delta: -1 };
  if (event.key === 'Enter') return { kind: 'enter' };
  if (event.key === 'Escape') return { kind: 'escape' };
  const letter = letterOf(event.key);
  if (!letter) return null;
  const group = ALPHABET.indexOf(letter) + 1;
  return group <= groups ? { kind: 'open', group } : null;
}
