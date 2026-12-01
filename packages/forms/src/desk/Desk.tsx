'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { ITEM_SLOTS, keyToAction, keymap, namesItems, type Answers, type FormDefinition, type ItemSlot, type Keymap, type Question } from '@hakemli/core';
import { Kbd, Progress, cn } from '@hakemli/ui';
import { MediaController } from '../media/controller';
import { MediaStage, PHONE_WIDTH } from '../media/MediaStage';
import { prefetchParts } from '../media/prefetch';
import type { StageFoot, StageItems, ViewPart } from '../media/types';
import { keyCap, type DeskLabels, type HelpEntry } from './labels';
import { QuestionView, namedWord } from './questions';
import { chosenLabel, deskStep, initialDesk, isLocked, itemTarget, leavesOnEscape, placeOf, resumeDesk, secondsLeft, takesPlace, type DeskEvent, type DeskResume, type DeskState } from './state';

export type DeskTask = {
  id: string;
  /** The task's items by slot: `a`, a pair's `b`, and on through a set. */
  items: StageItems;
  reference?: ViewPart;
  inputs?: ViewPart[];
  /** The fields the form shows, as label and value. */
  fields?: { label: string; value: string }[];
  /** A pair shown the other way round: item b on the left. Chosen per reviewer and recorded (rule 8). */
  flipped?: boolean;
  /** A set's slots in the order shown (`cadb`), chosen per reviewer and recorded; a pair may say `ab` or `ba` here too. */
  presented?: string;
};

/** `presented` is the order the items were shown in, by slot: `ab` or `ba` for a pair, a set's letters. */
export type Submission = { taskId: string; answers: Answers; presented: string; durationMs: number };

/**
 * The order a task's items are shown in, by slot: a pair's two (the other way round when `flipped`), a set's as it was
 * drawn, and `ab` for a single item, whose order means nothing.
 */
export function shownOrder(task: Pick<DeskTask, 'flipped' | 'presented'> | undefined, layout: FormDefinition['layout']): string {
  if (layout === 'set' && task?.presented) return task.presented;
  if (layout === 'pair') return task?.presented === 'ba' || task?.flipped ? 'ba' : 'ab';
  return 'ab';
}

/** A task's items by the place they are shown at: the first shown is `a`, whatever its slot. */
export function shownItems(task: DeskTask, order: string): StageItems {
  const shown: Partial<StageItems> = {};
  [...order].forEach((slot, place) => {
    const item = task.items[slot as keyof StageItems];
    if (item) shown[ITEM_SLOTS[place] as keyof StageItems] = item;
  });
  return shown.a ? (shown as StageItems) : task.items;
}

/**
 * What a ranking or a best-worst has named so far, as a word per place on screen: the item named first carries the
 * first place (or the best's name) wherever it is shown.
 */
export function namedMarks(question: Extract<Question, { type: 'rank' | 'best_worst' }>, value: Answers[string] | undefined, order: string, labels: Pick<DeskLabels, 'place'>): Partial<Record<ItemSlot, string>> {
  const marks: Partial<Record<ItemSlot, string>> = {};
  (Array.isArray(value) ? value : []).forEach((slot, index) => {
    marks[placeOf(slot, order) as ItemSlot] = namedWord(question, index, labels);
  });
  return marks;
}

/** A score per item's scores as a word per place on screen: each item carries its own score wherever it is shown. */
export function scoreMarks(value: Answers[string] | undefined, order: string): Partial<Record<ItemSlot, string>> {
  const marks: Partial<Record<ItemSlot, string>> = {};
  if (typeof value !== 'object' || Array.isArray(value)) return marks;
  for (const [slot, score] of Object.entries(value)) marks[placeOf(slot, order) as ItemSlot] = String(score);
  return marks;
}

export type DeskProps = {
  form: FormDefinition;
  tasks: DeskTask[];
  labels: DeskLabels;
  /** `preview` writes nothing: submissions stay on screen and `onSubmit` is never called. */
  mode: 'live' | 'preview';
  onSubmit?: (submission: Submission) => void;
  onUndo?: (taskId: string) => void;
  /** Told about every submission, also in preview, so a preview can show what would have been written. */
  onSubmitted?: (submission: Submission) => void;
  /**
   * Whether the desk listens to the keyboard (default true). A preview set inside a page listens only while it has the
   * focus, so the page's own keys and fields keep working beside it.
   */
  keyboard?: boolean;
  /** Called on Escape when the desk has nothing of its own to close: a preview over a page closes. */
  onExit?: () => void;
  /** Called on `G`, the board of groups: a group run goes back to its board. */
  onBoard?: () => void;
  /**
   * Where a queue taken up again starts: the answers already given (by task index) and which of them are the
   * reviewer's own to take back. Change it together with `tasks`; a new one starts the desk over.
   */
  initial?: DeskResume;
  /** What the end of the queue offers besides undo: the next group, the board. */
  doneActions?: ReactNode;
  className?: string;
};

/** The global keys the help lists, in its order. */
const HELP: { entry: HelpEntry; keys: string[] }[] = [
  { entry: 'submit', keys: ['Ctrl', 'Enter'] },
  { entry: 'undo', keys: ['u'] },
  { entry: 'nextTask', keys: ['j'] },
  { entry: 'prevTask', keys: ['k'] },
  { entry: 'nextOpen', keys: ['Shift', 'j'] },
  { entry: 'togglePlay', keys: [' '] },
  { entry: 'restart', keys: ['r'] },
  { entry: 'mute', keys: ['m'] },
  { entry: 'zoom', keys: ['z'] },
  { entry: 'switch', keys: ['x'] },
  { entry: 'frameBack', keys: [','] },
  { entry: 'frameForward', keys: ['.'] },
  { entry: 'slower', keys: ['['] },
  { entry: 'faster', keys: [']'] },
  { entry: 'inputs', keys: ['i'] },
  { entry: 'help', keys: ['?'] },
  { entry: 'escape', keys: ['Escape'] },
];

/** What the last submission chose and the way back: the key on a keyboard, a button on touch. Never names a variant. */
export function Confirmation({ text, labels, onUndo }: { text: string; labels: Pick<DeskLabels, 'undo'>; onUndo: () => void }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-[0.8125rem] text-ink">
      <span className="truncate">{text}</span>
      <span aria-hidden className="text-dim">
        ·
      </span>
      <button type="button" onClick={onUndo} className="flex shrink-0 items-center gap-1.5 rounded px-1 text-muted hover:bg-fill hover:text-ink pointer-coarse:min-h-11 pointer-coarse:px-3 pointer-coarse:text-sm">
        <Kbd className="pointer-coarse:hidden">U</Kbd> {labels.undo}
      </button>
    </span>
  );
}

const now = () => performance.now();

/** A phone's width (below Tailwind's `sm`): where a pair or a set is shown one item at a time (MediaStage). */
export const PHONE = '(max-width: 639px)';

/**
 * Whether the focus is on something that keeps the horizontal arrows for itself (keymap.ts, `handle`): a before/after
 * handle, or a ranking's named target, which they move.
 */
function onHandle(): boolean {
  return document.activeElement instanceof Element && document.activeElement.closest('[data-wipe-handle], [data-rank-target]') !== null;
}

/**
 * The desk: one task on one screen, answered from the keyboard (docs/product/forms.md, "Simplicity rules"). The rules
 * live in `deskStep`; this renders its state, feeds it key presses, clicks and swipes, and performs its effects.
 */
export function Desk({ form, tasks, labels, mode, onSubmit, onUndo, onSubmitted, keyboard = true, onExit, onBoard, initial, doneActions, className }: DeskProps) {
  const map: Keymap | null = useMemo(() => {
    const result = keymap(form);
    return result.ok ? result.keymap : null;
  }, [form]);
  const start = useCallback((at: number) => (initial ? resumeDesk(form, at, tasks.length, initial) : initialDesk(form, at)), [form, tasks, initial]);
  const [state, setState] = useState<DeskState>(() => start(now()));
  const current = useRef(state);
  const [overlay, setOverlay] = useState(false);
  const [lockedFlash, setLockedFlash] = useState(0);
  const [clock, setClock] = useState(now);
  // What the last submission chose, said in the header for a moment: `index` is the task, so an undo or a move drops it.
  const [confirmation, setConfirmation] = useState<{ index: number; text: string } | null>(null);
  // The view lock ended on this task: said once to a screen reader (not every second).
  const [unlocked, setUnlocked] = useState(false);
  const controller = useMemo(() => new MediaController(), []);
  const root = useRef<HTMLDivElement>(null);
  const task = tasks[state.index];
  const order = shownOrder(task, form.layout);
  const flipped = form.layout === 'pair' && order === 'ba';

  // A new form or a new queue starts over.
  useEffect(() => {
    const fresh = start(now());
    current.current = fresh;
    setState(fresh);
    setClock(now());
  }, [start]);

  const dispatch = useCallback(
    (event: DeskEvent) => {
      const before = current.current;
      const at = now();
      const shownTask = tasks[before.index];
      const shownAs = shownOrder(shownTask, form.layout);
      const step = deskStep(before, event, { form, tasks: tasks.length, now: at, flipped: form.layout === 'pair' && shownAs === 'ba', order: shownAs });
      current.current = step.state;
      setState(step.state);
      // The clock the lock is drawn with moves with every event, so a new task never reads an older time.
      setClock(at);
      // The next answer, an undo or a submit drops the last confirmation; a submission sets its own below.
      if (event.kind !== 'focus' && event.kind !== 'type' && event.kind !== 'help' && event.kind !== 'escape') setConfirmation(null);
      for (const effect of step.effects) {
        if (effect.kind === 'locked') setLockedFlash((n) => n + 1);
        if (effect.kind === 'submit') {
          const done = tasks[effect.index];
          if (!done) continue;
          const submission: Submission = { taskId: done.id, answers: effect.answers, presented: shownOrder(done, form.layout), durationMs: Math.round(effect.durationMs) };
          const chosen = chosenLabel(form, effect.answers, submission.presented);
          setConfirmation({ index: effect.index, text: chosen === undefined ? labels.sent : labels.chosen(chosen) });
          onSubmitted?.(submission);
          if (mode === 'live') onSubmit?.(submission);
        }
        if (effect.kind === 'undo') {
          const undone = tasks[effect.index];
          if (undone && mode === 'live') onUndo?.(undone.id);
        }
      }
    },
    [form, tasks, mode, labels, onSubmit, onSubmitted, onUndo],
  );

  // The keyboard: one key, one action (keymap.ts in core). Media keys go to the stage, the rest to the desk.
  useEffect(() => {
    if (!keyboard) return;
    const onKey = (event: KeyboardEvent) => {
      if (!map) return;
      const target = event.target;
      // A slider is an input nobody types into: the desk's keys stay the desk's while it has the focus.
      const inField = target instanceof Element && Boolean(target.closest('input:not([type="range"]), textarea, select, [contenteditable="true"]'));
      const state = current.current;
      const action = keyToAction(
        event,
        { typing: inField || state.typing !== null, overlay: state.help ? 'help' : overlay ? 'inputs' : null, focused: state.focused, handle: onHandle() },
        map,
      );
      if (!action) return;
      if (action.kind === 'board' && onBoard) {
        event.preventDefault();
        onBoard();
        return;
      }
      // Esc in a slider's number field leaves the field, and does not leave the desk.
      if (action.kind === 'escape' && inField && target instanceof HTMLElement && target.matches('[data-number-field]') && !state.help && !overlay) {
        target.blur();
        event.preventDefault();
        return;
      }
      if (action.kind === 'escape' && onExit && leavesOnEscape(state, overlay)) {
        event.preventDefault();
        onExit();
        return;
      }
      if (overlay && action.kind === 'escape') {
        controller.handle('escape');
        event.preventDefault();
        return;
      }
      if (action.kind !== 'escape' && action.kind !== 'help' && controller.handle(action.kind)) {
        event.preventDefault();
        return;
      }
      // Enter inside a field belongs to the field (a new tag, a new line); only Ctrl+Enter leaves it.
      if (action.kind === 'enter' && inField) return;
      event.preventDefault();
      dispatch(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [map, overlay, controller, dispatch, keyboard, onExit, onBoard]);

  // The view lock counts down on screen while it lasts.
  const locked = isLocked(state, { form, now: clock });
  useEffect(() => {
    if (!isLocked(state, { form, now: now() })) return;
    let frame = 0;
    const tick = () => {
      setClock(now());
      if (isLocked(current.current, { form, now: now() })) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state, form]);

  // The end of the lock is announced once; a new task (or one seen again, which is never locked) starts silent.
  const wasLocked = useRef(false);
  useEffect(() => {
    if (locked) {
      wasLocked.current = true;
      setUnlocked(false);
    } else if (wasLocked.current) {
      wasLocked.current = false;
      setUnlocked(true);
    }
  }, [locked]);
  useEffect(() => {
    wasLocked.current = false;
    setUnlocked(false);
  }, [state.index]);

  // The confirmation goes by itself after a couple of seconds.
  useEffect(() => {
    if (!confirmation) return;
    const timer = setTimeout(() => setConfirmation(null), 2500);
    return () => clearTimeout(timer);
  }, [confirmation]);

  // The next task's files load while this one is judged.
  useEffect(() => {
    const next = tasks[state.index + 1];
    if (!next) return;
    const parts = Object.values(next.items).filter((part): part is ViewPart => Boolean(part));
    return prefetchParts([...parts, ...(next.reference ? [next.reference] : []), ...(next.inputs ?? [])], document);
  }, [tasks, state.index]);

  // A swipe chooses (rule 7): in a pair toward the item on that side, alone right for the first answer, left for the second.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch') swipe.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || !map) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dy) > 40) return;
    // On a phone a pair's or a set's items are shown in turn: there a swipe moves between them, it does not answer.
    if (form.layout !== 'single' && (root.current?.clientWidth ?? window.innerWidth) < PHONE_WIDTH) return;
    const question = form.questions.find((q) => q.key === state.focused) ?? form.questions[0];
    if (question?.type !== 'choice') return;
    const keys = question.options.map((o) => o.key);
    // A set's items are tapped, not swiped at: a swipe has two directions and a set more than two items.
    if (form.layout === 'set' && keys.includes('a')) return;
    const option = form.layout === 'pair' && keys.includes('a') ? (dx < 0 ? 'a' : 'b') : dx > 0 ? keys[0] : keys[1];
    if (option) dispatch({ kind: 'answer', question: question.key, option });
  };

  // A button pressed with the pointer gives up the focus, so Space (play) does not press it again; a key press keeps it.
  const giveUpFocus = (event: MouseEvent) => {
    if (event.detail === 0 || !(event.target instanceof Element)) return;
    const button = event.target.closest('button');
    if (button instanceof HTMLElement) button.blur();
  };

  const onOverlay = useCallback((open: boolean) => setOverlay(open), []);
  // When the answers scroll within their panel (a phone), the question the focus moves to is brought into sight.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = panel.current;
    if (!box || box.scrollHeight <= box.clientHeight) return;
    box.querySelector(`[data-question="${CSS.escape(state.focused)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [state.focused, state.index]);
  const answers = state.answers[state.index] ?? {};
  // What a ranking or a best-worst has named so far is said on the items themselves: the focused question's, else the first's.
  const naming = [form.questions.find((q) => q.key === state.focused), ...form.questions].find((q): q is Extract<Question, { type: 'rank' | 'best_worst' }> => q !== undefined && namesItems(q));
  // A score per item says each item's score on it, and marks the one being scored.
  const scoring = [form.questions.find((q) => q.key === state.focused), ...form.questions].find((q): q is Extract<Question, { type: 'multi_slider' }> => q?.type === 'multi_slider');
  const marks = naming ? namedMarks(naming, answers[naming.key], order, labels) : scoring ? scoreMarks(answers[scoring.key], order) : undefined;
  const missing = new Set(state.problems.map((p) => p.question));

  if (!map) return null;

  // The cards of the items are targets when a question is about them: a click is the key of that item (deskStep).
  const target = form.layout !== 'single' && task ? itemTarget(form, state.focused) : undefined;
  const seconds = locked ? secondsLeft(state, { form, now: clock }) : 0;
  const foot: Partial<Record<ItemSlot, StageFoot>> | undefined = target
    ? Object.fromEntries(
        ITEM_SLOTS.filter((place) => shownItems(task as DeskTask, order)[place] !== undefined && takesPlace(form, target, place)).map((place) => {
          const cap = map.questions.find((q) => q.question === target.key)?.bindings.find((b) => b.option === place)?.keys[0];
          // A pair's sides are A and B; a set's items are their numbers.
          const name = form.layout === 'pair' ? (place === 'a' ? labels.media.a : labels.media.b) : String(ITEM_SLOTS.indexOf(place) + 1);
          const base = { cap: cap ? keyCap(cap) : undefined, text: labels.pick, name: labels.pickItem(name), countdown: seconds > 0 ? labels.seconds(seconds) : undefined };
          // A choice's item options are radios on the bars (the panel leaves them out); the rest stay plain buttons.
          if (target.type !== 'choice') return [place, base];
          const given = answers[target.key];
          return [place, { ...base, chosen: typeof given === 'string' && placeOf(given, order) === place, selected: labels.selected }];
        }),
      )
    : undefined;

  const header: ReactNode = (
    <header className="flex shrink-0 items-center gap-4 border-b border-line px-4 py-2.5">
      <div className="flex w-44 flex-col gap-1.5">
        <span className="font-mono text-[0.8125rem] text-muted tabular-nums">{labels.progress(Math.min(state.submitted.length + (state.done ? 0 : 1), tasks.length), tasks.length)}</span>
        <Progress value={state.submitted.length} max={tasks.length} label={labels.progress(state.submitted.length, tasks.length)} className="h-1" />
      </div>
      {mode === 'preview' && <span className="rounded-md border border-line-strong px-2 py-1 text-[0.75rem] text-muted">{labels.preview}</span>}
      {/* What was just chosen, with the way back: the key on a keyboard, a button on touch. Never names a variant. */}
      <div role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center">
        {confirmation && state.submitted.includes(confirmation.index) && <Confirmation text={confirmation.text} labels={labels} onUndo={() => dispatch({ kind: 'undo' })} />}
      </div>
      {/* The keyboard's help: nothing to read on a touch screen, where no key is pressed. */}
      <button type="button" onClick={() => dispatch({ kind: 'help' })} className="flex items-center gap-2 rounded-md px-2 py-1 text-[0.8125rem] text-muted hover:bg-fill hover:text-ink pointer-coarse:hidden">
        <Kbd>?</Kbd> {labels.help}
      </button>
    </header>
  );

  return (
    // Laid out by its own width (container queries), so a preview in a narrow column looks as it will on that width.
    <div ref={root} data-theme="dark" data-skin="room" className={cn('@container relative flex h-full min-h-0 flex-col bg-canvas text-ink', className)} onClick={giveUpFocus}>
      {header}
      {state.done || !task ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="type-heading text-ink">{labels.done}</p>
          <p className="max-w-[48ch] text-sm text-muted">{labels.doneBody}</p>
          <p className="flex items-center gap-2 text-[0.8125rem] text-muted">
            <Kbd>U</Kbd> {labels.undo}
          </p>
          {doneActions ? <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{doneActions}</div> : null}
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 p-4" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
            <MediaStage
              key={task.id}
              layout={form.layout}
              items={shownItems(task, order)}
              marks={marks}
              active={scoring && state.focused === scoring.key ? (state.item as ItemSlot) : undefined}
              reference={task.reference}
              inputs={task.inputs}
              fields={task.fields}
              onPick={foot ? (place) => dispatch({ kind: 'clickItem', place }) : undefined}
              foot={foot}
              footLabel={target?.type === 'choice' ? target.label : undefined}
              labels={labels.media}
              controller={controller}
              onOverlay={onOverlay}
            />
          </div>
          {/* On a phone the answers keep to half the screen and scroll within it: the item stays in sight (P2-06). */}
          <div ref={panel} className="relative max-h-[45dvh] shrink-0 overflow-y-auto border-t border-line px-4 pt-3 pb-4 @xl:max-h-none @xl:overflow-visible">
            {/* A CSS animation, not the React clock: even pace from empty, restarting for each task (the key). Not drawn on a task
                already seen (never locked). With reduced motion the global rule drops the animation and the bar stays full. */}
            {locked && (
              <div aria-hidden data-lock-bar className="absolute inset-x-0 top-0 h-0.5 overflow-hidden">
                <div
                  key={`${state.index}:${state.shownAt}`}
                  className="h-full origin-left bg-mark"
                  style={{ animation: `lock-fill ${form.behaviour.minViewMs}ms linear both` }}
                />
              </div>
            )}
            {/* Said once when the lock ends, not every second. */}
            <p aria-live="polite" className="sr-only">
              {unlocked ? labels.unlocked : ''}
            </p>
            {locked && (
              <p key={lockedFlash} role="status" className="mb-2 text-[0.75rem] text-muted">
                {labels.locked}
              </p>
            )}
            {/* Several questions flow as two columns, centred, so an odd last one sits under the others; one column when narrow. */}
            <div className="mx-auto flex max-w-5xl flex-wrap justify-center gap-2">
              {form.questions.map((question) => (
                <div key={question.key} className={cn('w-full min-w-0', form.questions.length > 2 && '@5xl:basis-[calc(50%-0.25rem)]')}>
                  <QuestionView
                    question={question}
                    value={answers[question.key]}
                    keys={map.questions.find((q) => q.question === question.key)}
                    focused={state.focused === question.key && form.questions.length > 1}
                    typing={state.typing === question.key}
                    missing={missing.has(question.key)}
                    flipped={flipped}
                    order={order}
                    pair={form.layout === 'pair'}
                    footed={foot !== undefined && target?.key === question.key && question.type === 'choice'}
                    item={state.item}
                    locked={locked}
                    left={locked ? secondsLeft(state, { form, now: clock }) : undefined}
                    labels={labels}
                    dispatch={dispatch}
                  />
                </div>
              ))}
            </div>
            <div className="mx-auto mt-2 flex max-w-5xl flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[0.75rem] text-muted">
              {/* Thumb-sized on a touch screen, without the keys nobody presses there. */}
              <button
                type="button"
                onClick={() => dispatch({ kind: 'undo' })}
                disabled={state.submitted.length === 0}
                className="flex items-center gap-1.5 rounded px-1 hover:text-ink disabled:opacity-40 pointer-coarse:min-h-11 pointer-coarse:px-3 pointer-coarse:text-sm"
              >
                <Kbd className="pointer-coarse:hidden">U</Kbd> {labels.undo}
              </button>
              <button
                type="button"
                onClick={() => dispatch({ kind: 'submit' })}
                className="flex items-center gap-1.5 rounded px-1 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:rounded-lg pointer-coarse:border pointer-coarse:border-line-strong pointer-coarse:px-4 pointer-coarse:text-sm pointer-coarse:text-ink"
              >
                <Kbd className="pointer-coarse:hidden">{keyCap('Ctrl')}</Kbd>
                <Kbd className="pointer-coarse:hidden">{keyCap('Enter')}</Kbd> {labels.submit}
              </button>
            </div>
          </div>
        </>
      )}
      {state.help && (
        <div role="dialog" aria-modal="true" aria-label={labels.help} className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-canvas/95 p-6 backdrop-blur-sm">
          <div className="grid w-full max-w-3xl gap-6 @3xl:grid-cols-2">
            <section className="flex flex-col gap-2">
              <h2 className="type-heading text-ink">{labels.keys.answer}</h2>
              {map.questions.map((q) => {
                const question = form.questions.find((f) => f.key === q.question);
                return (
                  <div key={q.question} className="flex flex-col gap-1.5 rounded-lg border border-line p-3">
                    <span className="text-[0.8125rem] font-medium text-ink">{question?.label}</span>
                    <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-[0.8125rem] text-muted">
                      {/* A ranking's and a best-worst's digits all do one thing: name the item at that place next. */}
                      {(q.type === 'rank' || q.type === 'best_worst') && (
                        <li className="flex flex-wrap items-center gap-1.5">
                          {q.bindings.flatMap((binding) => binding.keys).map((key) => (
                            <Kbd key={key}>{keyCap(key)}</Kbd>
                          ))}
                          <span>{labels.keys[q.type === 'rank' ? 'rank' : 'ends']}</span>
                        </li>
                      )}
                      {/* A score per item's digits go to an item, its arrows score it, Enter goes to the next one. */}
                      {q.type === 'multi_slider' && (
                        <>
                          <li className="flex flex-wrap items-center gap-1.5">
                            {q.bindings.filter((binding) => binding.option).flatMap((binding) => binding.keys).map((key) => (
                              <Kbd key={key}>{keyCap(key)}</Kbd>
                            ))}
                            <span>{labels.keys.items}</span>
                          </li>
                          <li className="flex items-center gap-1.5">
                            <Kbd>{keyCap('ArrowLeft')}</Kbd>
                            <Kbd>{keyCap('ArrowRight')}</Kbd>
                            <span>{labels.keys.slide}</span>
                          </li>
                          <li className="flex items-center gap-1.5">
                            <Kbd>{keyCap('Enter')}</Kbd>
                            <span>{labels.keys.nextItem}</span>
                          </li>
                        </>
                      )}
                      {(q.type === 'rank' || q.type === 'best_worst' || q.type === 'multi_slider' ? [] : q.bindings).map((binding, index) => {
                        const option = question && 'options' in question ? question.options.find((o) => o.key === binding.option) : undefined;
                        return (
                          <li key={index} className="flex items-center gap-1.5">
                            {binding.keys.map((key) => (
                              <Kbd key={key}>{keyCap(key)}</Kbd>
                            ))}
                            <span>{option?.label ?? (binding.value !== undefined ? String(binding.value) : q.type === 'slider' && !binding.keys.includes('Enter') ? labels.keys.slide : labels.keys.enter)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </section>
            <section className="flex flex-col gap-2">
              <h2 className="type-heading text-ink">{labels.help}</h2>
              <ul className="grid grid-cols-1 gap-1.5 text-[0.8125rem] text-muted">
                {HELP.map(({ entry, keys }) => (
                  <li key={entry} className="flex items-center gap-2">
                    <span className="flex w-28 shrink-0 gap-1">
                      {keys.map((key) => (
                        <Kbd key={key}>{keyCap(key)}</Kbd>
                      ))}
                    </span>
                    {labels.keys[entry]}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
