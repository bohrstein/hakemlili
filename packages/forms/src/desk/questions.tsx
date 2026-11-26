'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { ITEM_SLOTS, itemsNamed, type AnswerValue, type Question, type QuestionKeys } from '@hakemli/core';
import { Kbd, XIcon, cn } from '@hakemli/ui';
import { keyCap, type DeskLabels } from './labels';
import { DRAG_SLOP, dropAt, type DropEdge } from './reorder';
import { criteriaOptions, itemOf, mirrorScale, placeOf, sliderStart, typedScore, type DeskEvent } from './state';

export type QuestionProps = {
  question: Question;
  value: AnswerValue | undefined;
  keys: QuestionKeys | undefined;
  focused: boolean;
  typing: boolean;
  /** Required and still empty after a refused submit. */
  missing: boolean;
  flipped: boolean;
  /** The items in the order shown, by slot; a pair's follows `flipped` when not given. */
  order?: string;
  /** The place a score per item is scoring. */
  item?: string;
  locked: boolean;
  /** The question sits in a pair layout: a scale there is the graded pair, stored about the items. */
  pair?: boolean;
  /** The question's item options are chosen on the items' foot bars (the stage), so the panel leaves them out. */
  footed?: boolean;
  /** Whole seconds of the view lock left while it lasts: shown on each answer target in place of its key cap. */
  left?: number;
  labels: DeskLabels;
  dispatch: (event: DeskEvent) => void;
};

/** A large, clearly marked target: what the reviewer chose carries the marker (docs/design/direction.md). */
const OPTION =
  'flex min-h-11 items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-[background-color,border-color,color,translate] duration-100 active:translate-y-px disabled:pointer-events-none disabled:opacity-50';
const on = 'border-mark bg-mark text-on-mark';
const off = 'border-line-strong text-ink hover:bg-fill';

/**
 * The keys that give an answer. On a touch screen, where no key is pressed, they are left out, unless `keep`: a place's
 * number names the item at that place, keyboard or not.
 */
function KeyCaps({ keys, keep = false, left, labels }: { keys: string[] | undefined; keep?: boolean; left?: number; labels?: Pick<DeskLabels, 'seconds'> }) {
  // While the answers are locked the target counts the seconds down instead of naming its key.
  if (left !== undefined && left > 0 && labels) {
    return (
      <span aria-hidden className="shrink-0 font-mono text-[0.8125rem] tabular-nums text-muted">
        {labels.seconds(left)}
      </span>
    );
  }
  if (!keys || keys.length === 0) return null;
  return (
    <span aria-hidden className={cn('flex shrink-0 gap-1', !keep && 'pointer-coarse:hidden')}>
      {keys.map((key) => (
        <Kbd key={key}>{keyCap(key)}</Kbd>
      ))}
    </span>
  );
}

/** One question: its label, its answers each with the keys that give them, and what is chosen. */
export function QuestionView(props: QuestionProps) {
  const { question, focused, missing, labels } = props;
  return (
    <fieldset
      data-question={question.key}
      className={cn('flex min-w-0 flex-col gap-2 rounded-xl border px-3 pt-2 pb-3 transition-colors duration-100', focused ? 'border-line-strong bg-fill/50' : 'border-transparent')}
      onFocusCapture={() => props.dispatch({ kind: 'focus', question: question.key })}
    >
      <legend className="flex w-full flex-wrap items-baseline gap-x-2 px-1 text-sm">
        <span className={cn('font-medium', focused ? 'text-ink' : 'text-muted')}>{question.label}</span>
        {!question.required && <span className="text-[0.75rem] text-dim">{labels.optional}</span>}
        {missing && (
          <span role="alert" className="text-[0.75rem] text-bad">
            {labels.missing}
          </span>
        )}
      </legend>
      {question.type === 'choice' && <Choice {...props} question={question} />}
      {question.type === 'scale' && <Scale {...props} question={question} />}
      {question.type === 'slider' && <Slider {...props} question={question} />}
      {(question.type === 'rank' || question.type === 'best_worst') && <Named {...props} question={question} />}
      {question.type === 'multi_slider' && <Scores {...props} question={question} />}
      {question.type === 'multi' && <Multi {...props} question={question} />}
      {question.type === 'text' && <Text {...props} question={question} />}
    </fieldset>
  );
}

/** A choice's button: the width of its content (about 9 to 14 rem), 48 px high, its label left and its key cap at the right end. */
const CHOICE = 'min-h-12 min-w-36 max-w-56 justify-between pointer-coarse:min-h-12 focus-visible:border-ink';
/** A choice kept in the panel beside the foot bars (a tie, both bad): smaller and quieter, still a thumb on touch. */
const SECONDARY = 'min-h-9 min-w-28 max-w-56 justify-between text-[0.8125rem] pointer-coarse:min-h-11 focus-visible:border-ink';

/** Tone as a shape as well as a colour (docs/design/direction.md): a triangle up for good, down for bad; neutral has none. */
function ToneMark({ tone }: { tone: 'good' | 'bad' | 'neutral' | undefined }) {
  if (tone !== 'good' && tone !== 'bad') return null;
  return (
    <svg aria-hidden data-tone={tone} viewBox="0 0 10 10" className={cn('size-2.5 shrink-0', tone === 'good' ? 'text-good' : 'rotate-180 text-bad')}>
      <path d="M5 1.5 9.5 8.5H.5Z" fill="currentColor" />
    </svg>
  );
}

function Choice({ question, value, keys, flipped, order, locked, footed, left, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'choice' }> }) {
  // The options are shown by position: in a pair shown the other way round, "A" is the left item, which is b; in a
  // set, "2" is whatever item is shown second.
  const shown = typeof value === 'string' ? placeOf(value, order ?? (flipped ? 'ba' : 'ab')) : undefined;
  const slots: readonly string[] = ITEM_SLOTS;
  // The item options are the foot bars' (a radio each); what is left here (a tie, both bad) is secondary.
  // A criterion's row (several questions choose between the items) reads A, the tie, B, then both bad.
  const options = footed ? question.options.filter((option) => !slots.includes(option.key)) : criteriaOptions(question.options);
  if (options.length === 0) return null;
  return (
    <div role={footed ? 'group' : 'radiogroup'} aria-label={question.label} className="flex flex-wrap justify-center gap-2">
      {options.map((option) => {
        const chosen = shown === option.key;
        const caps = keys?.bindings.find((b) => b.option === option.key)?.keys;
        return (
          <button
            key={option.key}
            type="button"
            role={footed ? undefined : 'radio'}
            aria-checked={footed ? undefined : chosen}
            aria-pressed={footed ? chosen : undefined}
            disabled={locked}
            onClick={() => dispatch({ kind: 'answer', question: question.key, option: option.key })}
            className={cn(OPTION, footed ? SECONDARY : CHOICE, chosen ? on : off)}
          >
            <ToneMark tone={option.tone} />
            <span className="min-w-0 flex-1 text-left leading-tight">{option.label}</span>
            {/* A set's items are named by their numbers, which are their keys too: said once. */}
            {caps?.length === 1 && keyCap(caps[0] as string) === option.label && !left ? null : (
              <span className={cn('flex shrink-0', chosen ? 'text-on-mark' : 'text-muted')}>
                <KeyCaps keys={caps} left={left} labels={labels} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** What a ranking or a best-worst calls the item named at `index`: its place, or the end it is. */
export function namedWord(question: Extract<Question, { type: 'rank' | 'best_worst' }>, index: number, labels: Pick<DeskLabels, 'place'>): string {
  if (question.type === 'rank') return labels.place(index + 1);
  return index === 0 ? question.bestLabel : question.worstLabel;
}

/**
 * A ranking or a best-worst: one target per place on screen, under the same number as the item there, in a row that
 * wraps. Pressed one after another they name the items, the best first; each shows what it was named, and the line
 * under them says what the next press will name. A named target does nothing when pressed; `0` (or "start over") takes
 * all of it back. The last press does not send (D-049): once the answer is whole, "Tamam" (and `Enter`) does.
 *
 * In a ranking the named targets stand first, in the order given (the best on the left), the unnamed ones after them,
 * muted; a named one is dragged sideways to another place (pointer events with capture, so mouse and touch alike) or
 * moved with `←` `→` while it has the focus (`[data-rank-target]`, which the desk reports to the keymap as `handle`).
 * A best-worst keeps its targets where the items are and is not reordered.
 */
function Named({ question, value, keys, order, locked, left, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'rank' | 'best_worst' }> }) {
  const named = Array.isArray(value) ? value : [];
  const places = keys?.bindings ?? [];
  const wanted = itemsNamed(question, places.length);
  const whole = named.length >= wanted;
  const reorder = question.type === 'rank';
  const slotOf = (place: string) => itemOf(place, order ?? '');
  const indexOf = (place: string) => named.indexOf(slotOf(place));
  const targets = reorder ? [...named.flatMap((slot) => places.filter((b) => slotOf(b.option ?? '') === slot)), ...places.filter((b) => indexOf(b.option ?? '') < 0)] : places;

  const row = useRef<HTMLDivElement>(null);
  // The press being followed: it becomes a drag once the pointer has travelled DRAG_SLOP sideways.
  const press = useRef<{ id: number; place: string; x: number; active: boolean } | null>(null);
  const [drag, setDrag] = useState<{ place: string; dx: number; to: number; edge: DropEdge | null } | null>(null);
  // After a move the node may have been taken out and put back: its focus is given again.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (refocus.current === null) return;
    row.current?.querySelector<HTMLElement>(`[data-rank-target="${CSS.escape(refocus.current)}"]`)?.focus();
    refocus.current = null;
  });

  const others = (place: string) => [...(row.current?.querySelectorAll<HTMLElement>('[data-rank-target]') ?? [])].filter((node) => node.dataset.rankTarget !== place);
  const onPointerDown = (place: string) => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || locked) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    press.current = { id: event.pointerId, place, x: event.clientX, active: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    if (!start.active && Math.abs(dx) < DRAG_SLOP) return;
    start.active = true;
    const frame = row.current?.getBoundingClientRect();
    const boxes = others(start.place).map((node) => node.getBoundingClientRect());
    const { to, edge } = dropAt(boxes, event.clientX, event.clientY);
    setDrag({ place: start.place, dx, to, edge: edge && frame ? { x: edge.x - frame.left, top: edge.top - frame.top, bottom: edge.bottom - frame.top } : null });
  };
  const endPress = (event: PointerEvent<HTMLButtonElement>, drop: boolean) => {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    press.current = null;
    const moved = drag;
    setDrag(null);
    if (drop && start.active && moved) {
      refocus.current = start.place;
      dispatch({ kind: 'move', question: question.key, from: indexOf(start.place), to: moved.to });
    }
  };
  const onKeyDown = (place: string) => (event: KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const from = indexOf(place);
    const to = from + (event.key === 'ArrowRight' ? 1 : -1);
    refocus.current = place;
    dispatch({ kind: 'move', question: question.key, from, to });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div ref={row} role="group" aria-label={question.label} className="relative flex flex-wrap gap-2">
        {targets.map((binding) => {
          const place = binding.option ?? '';
          const at = indexOf(place);
          const movable = reorder && at >= 0;
          const dragging = drag?.place === place;
          return (
            <button
              key={place}
              type="button"
              aria-label={labels.item(Number(binding.keys[0] ?? 0))}
              aria-pressed={at >= 0}
              disabled={locked}
              data-rank-target={movable ? place : undefined}
              onClick={() => dispatch({ kind: 'pick', question: question.key, option: place })}
              onPointerDown={movable ? onPointerDown(place) : undefined}
              onPointerMove={movable ? onPointerMove : undefined}
              onPointerUp={movable ? (event) => endPress(event, true) : undefined}
              onPointerCancel={movable ? (event) => endPress(event, false) : undefined}
              onKeyDown={movable ? onKeyDown(place) : undefined}
              style={dragging ? { translate: `${drag.dx}px 0` } : undefined}
              className={cn(
                OPTION,
                'min-w-24 flex-1 basis-24',
                at >= 0 ? on : 'border-line text-muted hover:bg-fill',
                movable && 'cursor-grab touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                dragging && 'relative z-10 cursor-grabbing opacity-90 transition-none',
              )}
            >
              <KeyCaps keys={binding.keys} keep left={left} labels={labels} />
              <span className="flex-1 text-center">{at >= 0 ? namedWord(question, at, labels) : null}</span>
            </button>
          );
        })}
        {drag?.edge && <span aria-hidden data-drop-indicator className="pointer-events-none absolute z-20 w-0.5 rounded-full bg-mark" style={{ left: drag.edge.x - 1, top: drag.edge.top, height: drag.edge.bottom - drag.edge.top }} />}
      </div>
      <div className="flex min-h-6 items-center justify-between gap-4 text-[0.75rem] text-muted">
        <span aria-live="polite">{named.length < wanted ? labels.nextNamed(namedWord(question, named.length, labels)) : null}</span>
        <span className="flex items-center gap-3">
          {named.length > 0 && (
            <button
              type="button"
              disabled={locked}
              onClick={() => dispatch({ kind: 'clear', question: question.key })}
              className="flex items-center gap-1.5 rounded px-1 hover:text-ink disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3"
            >
              <Kbd className="pointer-coarse:hidden">0</Kbd> {labels.startOver}
            </button>
          )}
          {whole && (
            <button
              type="button"
              disabled={locked}
              // The same Enter the key sends: the question takes the focus first, so it is the one that goes on.
              onClick={() => {
                dispatch({ kind: 'focus', question: question.key });
                dispatch({ kind: 'enter' });
              }}
              className="flex min-h-9 items-center gap-2 rounded-lg border border-mark bg-mark px-3 text-sm font-medium text-on-mark disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-4"
            >
              {labels.confirm}
              <Kbd className="pointer-coarse:hidden">{keyCap('Enter')}</Kbd>
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * A score per item: one slider per place on screen, under the same number as the item there. The one being scored is
 * marked; its digit goes to it, the arrows move it. Untouched, a slider waits at its middle, dimmed, with no number.
 */
function Scores({ question, value, keys, order, item, locked, left, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'multi_slider' }> }) {
  const scores = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
  const places = (keys?.bindings ?? []).filter((binding) => binding.option !== undefined);
  // Enter in a row's number field moves `item` to the next row; the focus goes with it, so what is typed next scores
  // the row that is marked. Set only by that Enter, so a row focused any other way is left where it is.
  const follow = useRef<HTMLDivElement>(null);
  const following = useRef(false);
  useEffect(() => {
    if (!following.current) return;
    following.current = false;
    follow.current?.querySelector<HTMLInputElement>(`[data-number-field][data-place="${CSS.escape(item ?? '')}"]`)?.focus();
  });
  return (
    <div className="flex flex-col gap-1.5">
      <div ref={follow} role="group" aria-label={question.label} className="grid grid-cols-1 gap-x-6 gap-y-1 @5xl:grid-cols-2">
        {places.map((binding) => {
          const place = binding.option as string;
          const score = scores[itemOf(place, order ?? '')];
          const set = typeof score === 'number';
          const active = place === item;
          return (
            <div key={place} className={cn('flex items-center gap-2 rounded-lg border px-2', active ? 'border-mark' : 'border-transparent')}>
              <KeyCaps keys={binding.keys} keep left={left} labels={labels} />
              <Stepper
                value={set ? score : undefined}
                name={labels.itemScore(Number(binding.keys[0] ?? 0))}
                locked={locked}
                labels={labels}
                width="w-12"
                // The row's own control moves `item` to the row first, as focusing its range does.
                onNudge={(delta) => {
                  dispatch({ kind: 'item', question: question.key, option: place });
                  dispatch({ kind: 'nudge', question: question.key, delta });
                }}
                onType={(typed) => dispatch({ kind: 'scoreItem', question: question.key, option: place, value: typed })}
                onFocusField={() => dispatch({ kind: 'item', question: question.key, option: place })}
                place={place}
                onEnter={() => {
                  following.current = true;
                  dispatch({ kind: 'enter' });
                }}
                range={
              <input
                type="range"
                min={question.min}
                max={question.max}
                step={1}
                value={set ? score : sliderStart(question)}
                disabled={locked}
                aria-label={labels.itemScore(Number(binding.keys[0] ?? 0))}
                aria-current={active || undefined}
                onFocus={() => dispatch({ kind: 'item', question: question.key, option: place })}
                onChange={(event) => dispatch({ kind: 'scoreItem', question: question.key, option: place, value: Number(event.target.value) })}
                // A press on the handle where it waits changes nothing for the browser, so it is taken as the score here.
                onPointerUp={() => {
                  if (!set) dispatch({ kind: 'scoreItem', question: question.key, option: place, value: sliderStart(question) });
                }}
                onKeyDown={(event) => {
                  if (RANGE_KEYS.has(event.key)) event.preventDefault();
                }}
                className={cn('h-11 min-w-0 flex-1 cursor-pointer accent-mark disabled:pointer-events-none disabled:opacity-50', !set && 'opacity-50')}
              />
                }
              />
            </div>
          );
        })}
      </div>
      {(question.minLabel || question.maxLabel) && (
        <div className="flex justify-between gap-4 text-[0.75rem] text-muted">
          <span>{question.minLabel}</span>
          <span className="text-right">{question.maxLabel}</span>
        </div>
      )}
    </div>
  );
}

function Scale(props: QuestionProps & { question: Extract<Question, { type: 'scale' }> }) {
  const { question, value, keys, locked, flipped, pair, labels, dispatch } = props;
  // Stored about the items: in a flipped pair the cell lit is the mirrored one, the one pressed.
  const shownValue = typeof value === 'number' ? mirrorScale(question, value, flipped) : value;
  const values = Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i);
  const press = (n: number) => dispatch({ kind: 'score', question: question.key, value: n });
  const ends = (question.minLabel || question.maxLabel) && (
    <div className={cn('mx-auto flex w-full justify-between gap-4 text-[0.75rem] text-muted', !pair && 'max-w-md')}>
      <span>{question.minLabel}</span>
      <span className="text-right">{question.maxLabel}</span>
    </div>
  );
  if (pair) {
    // The graded pair: squares largest at the ends and smaller toward the middle, "A" left, "B" right, the middle equal.
    const middle = (values.length - 1) / 2;
    return (
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-start justify-center gap-1 @xl:gap-2">
          <span className="flex h-11 items-center font-medium text-ink">{labels.media.a}</span>
          <div role="radiogroup" aria-label={question.label} className="flex items-start gap-0.5 @xl:gap-1.5">
            {values.map((n, index) => {
              const chosen = shownValue === n;
              const size = middle === 0 ? GRADED_MAX : Math.round(GRADED_MIN + ((GRADED_MAX - GRADED_MIN) * Math.abs(index - middle)) / middle);
              const cap = keys?.bindings.find((b) => b.value === n)?.keys[0];
              const name = index === 0 ? question.minLabel : index === values.length - 1 ? question.maxLabel : undefined;
              return (
                <div key={n} className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    aria-label={name || String(n)}
                    aria-keyshortcuts={cap}
                    disabled={locked}
                    onClick={() => press(n)}
                    className="group flex size-11 items-center justify-center rounded-md disabled:pointer-events-none disabled:opacity-50"
                  >
                    <span
                      data-square=""
                      style={{ width: `${size}px`, height: `${size}px` }}
                      className={cn(
                        'rounded-md border transition-[background-color,border-color] duration-100 group-active:translate-y-px group-focus-visible:border-ink',
                        chosen ? 'border-mark bg-mark' : 'border-line-strong group-hover:bg-fill',
                      )}
                    />
                  </button>
                  {cap && (
                    <span aria-hidden className="pointer-coarse:hidden">
                      <Kbd>{keyCap(cap)}</Kbd>
                    </span>
                  )}
                  {index === middle && <span className="text-[0.75rem] whitespace-nowrap text-muted">{labels.equal}</span>}
                </div>
              );
            })}
          </div>
          <span className="flex h-11 items-center font-medium text-ink">{labels.media.b}</span>
        </div>
        {ends}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {/* One joined bar: the cells share their borders, only its two ends are rounded. */}
      <div role="radiogroup" aria-label={question.label} className="mx-auto flex w-full max-w-md">
        {values.map((n) => {
          const chosen = shownValue === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={String(n)}
              aria-keyshortcuts={keys?.bindings.find((b) => b.value === n)?.keys.join(' ')}
              disabled={locked}
              onClick={() => press(n)}
              className={cn(
                OPTION,
                'min-h-12 min-w-0 flex-1 justify-center rounded-none font-mono tabular-nums first:rounded-l-lg last:rounded-r-lg not-first:-ml-px focus-visible:z-10',
                chosen ? cn(on, 'relative z-10') : off,
              )}
            >
              {n}
            </button>
          );
        })}
      </div>
      {ends}
    </div>
  );
}

/** The squares of a graded pair: the ends' side and the middle's, in px (the hit area around each stays 44). */
const GRADED_MAX = 40;
const GRADED_MIN = 24;

/** Keys a range input moves itself with. The desk's own keys move the slider (keymap.ts); these would move it twice. */
const RANGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** The step buttons' look: a square, 36 px, 44 on touch. */
const STEP_BUTTON =
  'flex size-9 shrink-0 items-center justify-center rounded-md border border-line-strong text-lg leading-none text-ink hover:bg-fill disabled:pointer-events-none disabled:opacity-50 pointer-coarse:size-11';

/**
 * A slider's other ways in, in one place: `−` and `+` either side of the range, and a number field after it. The field
 * is text with a numeric keyboard rather than `type="number"`: no spinner and no wheel changing the answer, and an empty
 * field can mean "no answer yet". What is typed stays as typed while the field has the focus (typing 5 on the way to 50
 * must not turn into the lowest allowed value), is committed on every input, and is clamped by `score`; empty or not a
 * whole number leaves the answer alone and marks the field invalid. Enter commits and goes on, as on the slider; Esc
 * leaves the field.
 */
function Stepper({
  value,
  name,
  locked,
  labels,
  range,
  onNudge,
  onType,
  onFocusField,
  onEnter,
  place,
  width,
}: {
  value: number | undefined;
  name: string;
  locked: boolean;
  labels: Pick<DeskLabels, 'decrease' | 'increase'>;
  range: ReactNode;
  onNudge: (delta: number) => void;
  onType: (value: number) => void;
  onFocusField: () => void;
  onEnter: () => void;
  /** A score per item's row: which place the field belongs to (so the focus can follow `item`). */
  place?: string;
  width?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === undefined ? '' : String(value));
  const typed = draft === null ? undefined : typedScore(draft);
  const invalid = draft !== null && typed === undefined && (draft.trim() !== '' || value !== undefined);
  const step = (sign: 1 | -1) => (event: MouseEvent) => {
    setDraft(null);
    onNudge(sign * (event.shiftKey ? 10 : 1));
  };
  return (
    <>
      <button type="button" aria-label={labels.decrease} disabled={locked} onClick={step(-1)} className={STEP_BUTTON}>
        <span aria-hidden>−</span>
      </button>
      {range}
      <button type="button" aria-label={labels.increase} disabled={locked} onClick={step(1)} className={STEP_BUTTON}>
        <span aria-hidden>+</span>
      </button>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        data-number-field
        data-place={place}
        aria-label={name}
        aria-invalid={invalid || undefined}
        value={shown}
        disabled={locked}
        onFocus={onFocusField}
        onBlur={() => setDraft(null)}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          const number = typedScore(text);
          if (number !== undefined) onType(number);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            setDraft(null);
            onEnter();
          } else if (event.key === 'Escape') {
            event.currentTarget.blur();
          }
        }}
        className={cn(
          'h-9 shrink-0 rounded-md border bg-canvas text-center font-mono text-base tabular-nums text-ink outline-none focus-visible:border-mark disabled:opacity-50 pointer-coarse:h-11',
          width ?? 'w-14',
          invalid ? 'border-bad' : 'border-line-strong',
        )}
      />
    </>
  );
}

function Slider({ question, value, keys, locked, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'slider' }> }) {
  const set = typeof value === 'number';
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Stepper
          value={set ? value : undefined}
          name={question.label}
          locked={locked}
          labels={labels}
          onNudge={(delta) => dispatch({ kind: 'nudge', question: question.key, delta })}
          onType={(typed) => dispatch({ kind: 'score', question: question.key, value: typed })}
          onFocusField={() => dispatch({ kind: 'focus', question: question.key })}
          onEnter={() => dispatch({ kind: 'enter' })}
          range={
        <input
          type="range"
          min={question.min}
          max={question.max}
          step={1}
          // Untouched, the handle waits at the middle, dimmed: that is not an answer yet.
          value={set ? value : sliderStart(question)}
          disabled={locked}
          aria-label={question.label}
          aria-keyshortcuts={keys?.bindings.flatMap((b) => b.keys).join(' ')}
          onChange={(event) => dispatch({ kind: 'score', question: question.key, value: Number(event.target.value) })}
          // A press on the handle where it waits changes nothing for the browser, so it is taken as the answer here.
          onPointerUp={() => {
            if (!set) dispatch({ kind: 'score', question: question.key, value: sliderStart(question) });
          }}
          onKeyDown={(event) => {
            if (RANGE_KEYS.has(event.key)) event.preventDefault();
          }}
          className={cn('h-11 min-w-0 flex-1 cursor-pointer accent-mark disabled:pointer-events-none disabled:opacity-50', !set && 'opacity-50')}
        />
          }
        />
        <KeyCaps keys={['ArrowLeft', 'ArrowRight']} />
      </div>
      {(question.minLabel || question.maxLabel) && (
        <div className="flex justify-between gap-4 text-[0.75rem] text-muted">
          <span>{question.minLabel}</span>
          <span className="text-right">{question.maxLabel}</span>
        </div>
      )}
    </div>
  );
}

function Multi({ question, value, keys, typing, locked, left, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'multi' }> }) {
  const picked = Array.isArray(value) ? value : [];
  const listed = new Set(question.options.map((o) => o.key));
  const free = picked.filter((tag) => !listed.has(tag));
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (typing) field.current?.focus();
    else if (document.activeElement === field.current) field.current?.blur();
  }, [typing]);

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    // Enter adds what is typed; Enter on an empty field is done with the tags.
    if (draft.trim()) {
      dispatch({ kind: 'addTag', question: question.key, tag: draft });
      setDraft('');
    } else {
      dispatch({ kind: 'done', question: question.key });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {question.options.length > 0 && (
        <div role="group" aria-label={question.label} className="flex flex-wrap gap-2">
          {question.options.map((option) => {
            const chosen = picked.includes(option.key);
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={chosen}
                disabled={locked}
                onClick={() => dispatch({ kind: 'toggle', question: question.key, option: option.key })}
                className={cn(OPTION, chosen ? on : off)}
              >
                <KeyCaps keys={keys?.bindings.find((b) => b.option === option.key)?.keys} left={left} labels={labels} />
                {option.label}
              </button>
            );
          })}
        </div>
      )}
      {question.allowCustom && (
        <div className="flex flex-wrap items-center gap-2">
          {free.map((tag) => (
            <span key={tag} className="inline-flex h-8 items-center gap-1 rounded-md border border-line-strong pr-1 pl-2.5 text-[0.8125rem] text-ink">
              {tag}
              <button type="button" aria-label={labels.removeTag(tag)} onClick={() => dispatch({ kind: 'removeTag', question: question.key, tag })} className="rounded p-1 text-muted hover:bg-fill hover:text-ink">
                <XIcon aria-hidden className="size-3" />
              </button>
            </span>
          ))}
          <input
            ref={field}
            value={draft}
            disabled={locked}
            placeholder={labels.tagPlaceholder}
            aria-label={question.label}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={() => dispatch({ kind: 'type', question: question.key })}
            onBlur={() => dispatch({ kind: 'type', question: null })}
            onKeyDown={onKey}
            className="h-9 min-w-48 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-dim focus-visible:border-ink pointer-coarse:h-11"
          />
          {!typing && <KeyCaps keys={['Enter']} />}
        </div>
      )}
    </div>
  );
}

function Text({ question, value, typing, locked, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'text' }> }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (typing) field.current?.focus();
    else if (document.activeElement === field.current) field.current?.blur();
  }, [typing]);
  const text = typeof value === 'string' ? value : '';
  return (
    <div className="flex items-start gap-2">
      <textarea
        ref={field}
        value={text}
        rows={question.multiline ? 2 : 1}
        maxLength={question.maxLength}
        disabled={locked}
        placeholder={labels.textPlaceholder}
        aria-label={question.label}
        onChange={(event) => dispatch({ kind: 'text', question: question.key, value: event.target.value })}
        onFocus={() => dispatch({ kind: 'type', question: question.key })}
        onBlur={() => dispatch({ kind: 'type', question: null })}
        className="min-h-9 flex-1 resize-none rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-dim focus-visible:border-ink"
      />
      {!typing && <KeyCaps keys={['Enter']} />}
    </div>
  );
}
