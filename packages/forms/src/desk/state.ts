/**
 * What the desk does, as a pure function: one event in, the next state and the effects out (docs/product/forms.md,
 * "Simplicity rules"). The desk component only renders the state and performs the effects, so the rules are tested
 * here without a browser.
 *
 * - One question, one key: with a single required choice or scale, the answer submits and the next task opens.
 * - A slider has no last key: the arrows (or the pointer) move it, the first press placing it at its middle, and Enter
 *   goes on; it never submits by itself.
 * - Focus moves by itself: each answer moves the focus to the next question; the last one submits once everything
 *   required is answered. `autoAdvance: false` leaves the submit to the reviewer (Enter or Ctrl+Enter).
 * - Answers stay locked until the form's minimum view time has passed on a task seen for the first time.
 * - Undo takes back the last submitted answer: the desk goes back to that task with its answers, to change them.
 * - In a pair shown the other way round, the left item is `b`: answers are stored against the item, never the side.
 *   A set is shown in an order of its own (`order`): the option at a place means the item shown there.
 * - A ranking and a best-worst are answered by naming items one after another (the best first): a number already
 *   used does nothing, `0` starts over. A ranking's last place is whoever is left, so it is never pressed. The answer
 *   goes on (and sends) once it names as many items as it must.
 * - A score per item scores one item at a time, the one at `item` (a place): its digit goes there, the arrows (or the
 *   pointer) move its score as a slider's, Enter goes to the next place, and from the last one on, as a slider does.
 */
import {
  ITEM_SLOTS,
  itemSlots,
  itemsNamed,
  namesItems,
  normalizeTag,
  validateAnswers,
  type Action,
  type AnswerProblem,
  type Answers,
  type FormDefinition,
  type Question,
} from '@hakemli/core';

export type DeskState = {
  /** The task on screen. */
  index: number;
  /** Answers per task index: in progress, or as submitted. */
  answers: Record<number, Answers>;
  /** Submitted task indexes, oldest first: what undo takes back. */
  submitted: number[];
  /** Tasks shown at least once: the minimum view time applies on the first time only. */
  seen: number[];
  focused: string;
  /** The place a score per item is scoring (`a` the first shown). */
  item: string;
  /** The question being typed into: a text question or a multi's free-tag field. */
  typing: string | null;
  shownAt: number;
  help: boolean;
  /** Every task was submitted and the last one has been left. */
  done: boolean;
  /** Why the last submit was refused. */
  problems: AnswerProblem[];
};

export type DeskEvent =
  | Action
  | { kind: 'text'; question: string; value: string }
  | { kind: 'addTag'; question: string; tag: string }
  | { kind: 'removeTag'; question: string; tag: string }
  | { kind: 'focus'; question: string }
  /** A score per item under the pointer: the item at `option` (a place) put at `value`. */
  | { kind: 'scoreItem'; question: string; option: string; value: number }
  | { kind: 'type'; question: string | null }
  /** Done with a field (Enter on an empty tag field): out of it, and on as after an answer. */
  | { kind: 'done'; question: string }
  | { kind: 'go'; index: number };

export type DeskEffect = { kind: 'submit'; index: number; answers: Answers; durationMs: number } | { kind: 'undo'; index: number } | { kind: 'locked' };

export type DeskContext = {
  form: FormDefinition;
  tasks: number;
  now: number;
  /** The current task's pair is shown the other way round: the left item is `b`. */
  flipped: boolean;
  /** The current task's items in the order shown, by slot (`ba`, `cadb`). Without it, a pair's follows `flipped`. */
  order?: string;
};

export type DeskStep = { state: DeskState; effects: DeskEffect[] };

const first = (form: FormDefinition) => form.questions[0]?.key ?? '';

export function initialDesk(form: FormDefinition, now: number, index = 0): DeskState {
  return { index, answers: {}, submitted: [], seen: [index], focused: first(form), item: 'a', typing: null, shownAt: now, help: false, done: false, problems: [] };
}

/** What a queue taken up again starts from: the answers already given, and which of them the reviewer may take back. */
export type DeskResume = { answers: Record<number, Answers>; submitted: number[] };

/**
 * A queue taken up again (a reload, a group continued another day): every answer given is shown, the reviewer's own
 * can be taken back, and the first task without an answer is on screen. With every task answered the desk is done.
 */
export function resumeDesk(form: FormDefinition, now: number, total: number, resume: DeskResume): DeskState {
  const open = Array.from({ length: total }, (_, i) => i).find((i) => resume.answers[i] === undefined);
  const state = initialDesk(form, now, open ?? Math.max(total - 1, 0));
  const submitted = resume.submitted.filter((i) => i >= 0 && i < total && resume.answers[i] !== undefined);
  return { ...state, answers: resume.answers, submitted, done: total > 0 && open === undefined };
}

/**
 * The item an option means. Options that pick an item are named by place (`a` the first shown, `b` the second ...);
 * `order` says which item is at each place. Any other option means itself.
 */
export function itemOf(option: string, order: string): string {
  const place = (ITEM_SLOTS as readonly string[]).indexOf(option);
  return order.length > 1 && place >= 0 && place < order.length ? (order[place] as string) : option;
}

/** The other way round: the place an answer's item is shown at, as the option of that place. */
export function placeOf(value: string, order: string): string {
  const at = value.length === 1 ? order.indexOf(value) : -1;
  return order.length > 1 && at >= 0 ? (ITEM_SLOTS[at] as string) : value;
}

/** The item an option means: in a pair shown the other way round, a and b trade places. */
export function canonical(option: string, flipped: boolean): string {
  return itemOf(option, flipped ? 'ba' : 'ab');
}

export function isLocked(state: DeskState, context: Pick<DeskContext, 'form' | 'now'>): boolean {
  const { minViewMs } = context.form.behaviour;
  return minViewMs > 0 && context.now - state.shownAt < minViewMs;
}

const question = (form: FormDefinition, key: string): Question | undefined => form.questions.find((q) => q.key === key);

type Slider = Extract<Question, { type: 'slider' | 'multi_slider' }>;
const within = (q: Slider, value: number) => Math.min(q.max, Math.max(q.min, value));
/** Where a slider nobody has touched is drawn, and where the first key press puts it: its middle. */
export const sliderStart = (q: Pick<Slider, 'min' | 'max'>) => Math.round((q.min + q.max) / 2);

function answered(value: Answers[string] | undefined): boolean {
  return value !== undefined && !(Array.isArray(value) && value.length === 0) && !(typeof value === 'string' && value.trim() === '');
}

/** Whether a question has its whole answer: a ranking or a best-worst half named is not answered yet. */
function filled(form: FormDefinition, q: Question, value: Answers[string] | undefined): boolean {
  if (!answered(value)) return false;
  // A score per item is whole once every item of the set has its score.
  if (q.type === 'multi_slider') return typeof value === 'object' && !Array.isArray(value) && itemSlots(form.size ?? 0).every((slot) => typeof value[slot] === 'number');
  return !namesItems(q) || (Array.isArray(value) && value.length >= itemsNamed(q, form.size ?? 0));
}

function complete(form: FormDefinition, answers: Answers): boolean {
  return form.questions.every((q) => !q.required || filled(form, q, answers[q.key]));
}

function show(state: DeskState, index: number, now: number, form: FormDefinition): DeskState {
  const seen = state.seen.includes(index);
  return {
    ...state,
    index,
    focused: first(form),
    item: 'a',
    typing: null,
    problems: [],
    // A task seen before is not locked again.
    shownAt: seen ? now - form.behaviour.minViewMs : now,
    seen: seen ? state.seen : [...state.seen, index],
  };
}

function submit(state: DeskState, context: DeskContext): DeskStep {
  const { form, tasks, now } = context;
  const result = validateAnswers(form, state.answers[state.index] ?? {});
  if (!result.ok) {
    const firstProblem = form.questions.find((q) => result.problems.some((p) => p.question === q.key));
    return { state: { ...state, problems: result.problems, focused: firstProblem?.key ?? state.focused, typing: null }, effects: [] };
  }
  const effects: DeskEffect[] = [{ kind: 'submit', index: state.index, answers: result.answers, durationMs: Math.max(0, now - state.shownAt) }];
  const submitted = [...state.submitted.filter((i) => i !== state.index), state.index];
  const stored = { ...state, submitted, answers: { ...state.answers, [state.index]: result.answers }, problems: [] };
  if (state.index + 1 >= tasks) return { state: { ...stored, typing: null, done: true }, effects };
  return { state: show(stored, state.index + 1, now, form), effects };
}

/**
 * After an answer to `key`: on to the next question, or submit when it was the last one and nothing is missing. With
 * one question that is the whole rule of "one question, one key". Something missing moves the focus there without a
 * scolding: the missing mark appears only when a submit is refused.
 */
function advance(state: DeskState, key: string, context: DeskContext): DeskStep {
  const { form } = context;
  const answers = state.answers[state.index] ?? {};
  const at = form.questions.findIndex((q) => q.key === key);
  const next = form.questions[at + 1];
  if (next) return { state: { ...state, focused: next.key }, effects: [] };
  if (complete(form, answers) && form.behaviour.autoAdvance) return submit(state, context);
  const missing = form.questions.find((q) => q.required && !filled(form, q, answers[q.key]));
  return { state: { ...state, focused: missing?.key ?? key }, effects: [] };
}

function setAnswer(state: DeskState, key: string, value: Answers[string] | undefined): DeskState {
  const current = { ...(state.answers[state.index] ?? {}) };
  if (value === undefined) delete current[key];
  else current[key] = value;
  return { ...state, answers: { ...state.answers, [state.index]: current }, problems: [] };
}

type Scores = Extract<Question, { type: 'multi_slider' }>;

/** The score of the item at a place, if it has one: the place is turned into the item shown there. */
function scoreAt(state: DeskState, q: Scores, place: string, context: DeskContext): number | undefined {
  const value = state.answers[state.index]?.[q.key];
  const slot = itemOf(place, context.order ?? itemSlots(context.form.size ?? 0).join(''));
  return typeof value === 'object' && !Array.isArray(value) ? value[slot] : undefined;
}

/** The item at a place given a score, the others kept. */
function setScore(state: DeskState, q: Scores, place: string, score: number, context: DeskContext): DeskState {
  const value = state.answers[state.index]?.[q.key];
  const slot = itemOf(place, context.order ?? itemSlots(context.form.size ?? 0).join(''));
  const scores = typeof value === 'object' && !Array.isArray(value) ? value : {};
  return setAnswer(state, q.key, { ...scores, [slot]: score });
}

/**
 * Whether Escape should leave the desk: only when it has nothing of its own to close (the help, a field being typed in,
 * the inputs viewer). A preview opened over a page closes on it; a reviewer's desk has nowhere to go.
 */
export function leavesOnEscape(state: Pick<DeskState, 'help' | 'typing'>, overlay: boolean): boolean {
  return !state.help && state.typing === null && !overlay;
}

export function deskStep(state: DeskState, event: DeskEvent, context: DeskContext): DeskStep {
  const { form, tasks, now, flipped } = context;
  const none = (next: DeskState = state): DeskStep => ({ state: next, effects: [] });
  const answering =
    event.kind === 'answer' || event.kind === 'pick' || event.kind === 'score' || event.kind === 'scoreItem' || event.kind === 'nudge' || event.kind === 'toggle' || event.kind === 'clear';
  if (state.done && event.kind !== 'undo' && event.kind !== 'prevTask' && event.kind !== 'go' && event.kind !== 'help' && event.kind !== 'escape') return none();
  if (answering && isLocked(state, context)) return { state, effects: [{ kind: 'locked' }] };

  switch (event.kind) {
    case 'answer': {
      const q = question(form, event.question);
      if (q?.type !== 'choice') return none();
      const option = itemOf(event.option, context.order ?? (flipped ? 'ba' : 'ab'));
      if (!q.options.some((o) => o.key === option)) return none();
      return advance({ ...setAnswer(state, q.key, option), focused: q.key }, q.key, context);
    }
    case 'pick': {
      const q = question(form, event.question);
      if (!q || !namesItems(q)) return none();
      const size = form.size ?? 0;
      const slots: readonly string[] = itemSlots(size);
      const slot = itemOf(event.option, context.order ?? slots.join(''));
      const current = state.answers[state.index]?.[q.key];
      const named = Array.isArray(current) ? current : [];
      const wanted = itemsNamed(q, size);
      // A number already used does nothing (a second press by mistake must not undo the first); `0` starts over.
      if (!slots.includes(slot) || named.includes(slot) || named.length >= wanted) return none({ ...state, focused: q.key });
      let next = [...named, slot];
      // The last place of a ranking is whoever is left.
      const left = slots.filter((s) => !next.includes(s));
      if (q.type === 'rank' && left.length === 1) next = [...next, left[0] as string];
      const stored = { ...setAnswer(state, q.key, next), focused: q.key };
      return next.length >= wanted ? advance(stored, q.key, context) : none(stored);
    }
    case 'score': {
      const q = question(form, event.question);
      // A slider under the pointer: where it is put, to the nearest whole number inside its ends. No advance: a drag
      // passes many values.
      if (q?.type === 'slider') return Number.isFinite(event.value) ? none({ ...setAnswer(state, q.key, within(q, Math.round(event.value))), focused: q.key }) : none();
      if (q?.type !== 'scale' || event.value < q.min || event.value > q.max) return none();
      return advance({ ...setAnswer(state, q.key, event.value), focused: q.key }, q.key, context);
    }
    case 'item': {
      const q = question(form, event.question);
      if (q?.type !== 'multi_slider' || !itemSlots(form.size ?? 0).includes(event.option as never)) return none();
      return none({ ...state, focused: q.key, item: event.option });
    }
    case 'scoreItem': {
      const q = question(form, event.question);
      if (q?.type !== 'multi_slider' || !itemSlots(form.size ?? 0).includes(event.option as never) || !Number.isFinite(event.value)) return none();
      // No advance: a drag passes many values.
      return none({ ...setScore(state, q, event.option, within(q, Math.round(event.value)), context), focused: q.key, item: event.option });
    }
    case 'nudge': {
      const q = question(form, event.question);
      if (q?.type === 'multi_slider') {
        const current = scoreAt(state, q, state.item, context);
        // The first press places the item's score at the middle; after that it moves.
        return none({ ...setScore(state, q, state.item, current === undefined ? sliderStart(q) : within(q, current + event.delta), context), focused: q.key });
      }
      if (q?.type !== 'slider') return none();
      const current = state.answers[state.index]?.[q.key];
      // The first press places the slider at its middle; after that it moves.
      const next = typeof current === 'number' ? within(q, current + event.delta) : sliderStart(q);
      return none({ ...setAnswer(state, q.key, next), focused: q.key });
    }
    case 'toggle': {
      const q = question(form, event.question);
      if (q?.type !== 'multi') return none();
      const current = (state.answers[state.index]?.[q.key] as string[] | undefined) ?? [];
      const next = current.includes(event.option) ? current.filter((o) => o !== event.option) : [...current, event.option];
      return none({ ...setAnswer(state, q.key, next.length > 0 ? next : undefined), focused: q.key });
    }
    case 'clear':
      return none(setAnswer(state, event.question, undefined));
    case 'text': {
      const q = question(form, event.question);
      if (q?.type !== 'text') return none();
      return none(setAnswer(state, q.key, event.value.length > 0 ? event.value.slice(0, q.maxLength) : undefined));
    }
    case 'addTag': {
      const q = question(form, event.question);
      const tag = normalizeTag(event.tag);
      if (q?.type !== 'multi' || !q.allowCustom || !tag) return none();
      const current = (state.answers[state.index]?.[q.key] as string[] | undefined) ?? [];
      return none(current.includes(tag) ? state : setAnswer(state, q.key, [...current, tag]));
    }
    case 'removeTag': {
      const current = (state.answers[state.index]?.[event.question] as string[] | undefined) ?? [];
      const next = current.filter((t) => t !== event.tag);
      return none(setAnswer(state, event.question, next.length > 0 ? next : undefined));
    }
    case 'focus':
      return question(form, event.question) ? none({ ...state, focused: event.question }) : none();
    case 'type':
      return none({ ...state, typing: event.question, ...(event.question ? { focused: event.question } : {}) });
    case 'done':
      return question(form, event.question) ? advance({ ...state, typing: null, focused: event.question }, event.question, context) : none();
    case 'enter': {
      const q = question(form, state.focused);
      if (!q) return none();
      // Into the field of a text question, or of a multi that takes free tags.
      if (q.type === 'text' || (q.type === 'multi' && q.allowCustom)) return none({ ...state, typing: q.key });
      const answers = state.answers[state.index] ?? {};
      if (q.type === 'multi_slider') {
        // On to the next item; from the last one, to the first item still without a score, and once all have one, on.
        const places: readonly string[] = itemSlots(form.size ?? 0);
        const next = places[places.indexOf(state.item) + 1];
        if (next) return none({ ...state, item: next });
        const open = places.find((place) => scoreAt(state, q, place, context) === undefined);
        if (open) return none({ ...state, item: open });
      }
      const last = form.questions[form.questions.length - 1]?.key === q.key;
      if (last && complete(form, answers)) return submit(state, context);
      return advance(state, q.key, { ...context, form: { ...form, behaviour: { ...form.behaviour, autoAdvance: false } } });
    }
    case 'submit':
      return submit({ ...state, typing: null }, context);
    case 'undo': {
      const index = state.submitted[state.submitted.length - 1];
      if (index === undefined) return none();
      const back = show({ ...state, submitted: state.submitted.slice(0, -1), done: false }, index, now, form);
      return { state: back, effects: [{ kind: 'undo', index }] };
    }
    case 'nextTask':
      return state.index + 1 < tasks ? none(show(state, state.index + 1, now, form)) : none();
    case 'prevTask':
      if (state.done) return none(show({ ...state, done: false }, state.index, now, form));
      return state.index > 0 ? none(show(state, state.index - 1, now, form)) : none();
    case 'nextOpen': {
      for (let step = 1; step <= tasks; step += 1) {
        const index = (state.index + step) % tasks;
        if (!state.submitted.includes(index)) return none(show(state, index, now, form));
      }
      return none();
    }
    case 'go':
      return event.index >= 0 && event.index < tasks ? none(show({ ...state, done: false }, event.index, now, form)) : none();
    case 'help':
      return none({ ...state, help: !state.help });
    case 'escape':
      if (state.help) return none({ ...state, help: false });
      return none({ ...state, typing: null });
    default:
      // Media keys belong to the stage (MediaController); the board to the board screen.
      return none();
  }
}
