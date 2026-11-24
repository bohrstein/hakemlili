'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { itemsNamed, type AnswerValue, type Question, type QuestionKeys } from '@hakemli/core';
import { Kbd, XIcon, cn } from '@hakemli/ui';
import { keyCap, type DeskLabels } from './labels';
import { itemOf, placeOf, sliderStart, type DeskEvent } from './state';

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
function KeyCaps({ keys, keep = false }: { keys: string[] | undefined; keep?: boolean }) {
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

function Choice({ question, value, keys, flipped, order, locked, dispatch }: QuestionProps & { question: Extract<Question, { type: 'choice' }> }) {
  // The options are shown by position: in a pair shown the other way round, "A" is the left item, which is b; in a
  // set, "2" is whatever item is shown second.
  const shown = typeof value === 'string' ? placeOf(value, order ?? (flipped ? 'ba' : 'ab')) : undefined;
  return (
    <div role="radiogroup" aria-label={question.label} className={cn('grid gap-2', question.options.length > 2 ? 'grid-cols-2 @5xl:grid-cols-4' : 'grid-cols-2')}>
      {question.options.map((option) => {
        const chosen = shown === option.key;
        const caps = keys?.bindings.find((b) => b.option === option.key)?.keys;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={chosen}
            disabled={locked}
            onClick={() => dispatch({ kind: 'answer', question: question.key, option: option.key })}
            className={cn(OPTION, chosen ? on : off)}
          >
            {/* A set's items are named by their numbers, which are their keys too: said once. */}
            {caps?.length === 1 && keyCap(caps[0] as string) === option.label ? null : <KeyCaps keys={caps} />}
            <span className="flex-1 text-center">{option.label}</span>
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
 * A ranking or a best-worst: one target per place on screen, under the same number as the item there. Pressed one after
 * another they name the items, the best first; each shows what it was named, and the line under them what the next
 * press will name. A named target does nothing; `0` (or "start over") takes all of it back.
 */
function Named({ question, value, keys, order, locked, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'rank' | 'best_worst' }> }) {
  const named = Array.isArray(value) ? value : [];
  const places = keys?.bindings ?? [];
  const wanted = itemsNamed(question, places.length);
  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label={question.label} className="grid grid-cols-2 gap-2 @5xl:grid-cols-4">
        {places.map((binding) => {
          const place = binding.option ?? '';
          const at = named.indexOf(itemOf(place, order ?? ''));
          return (
            <button
              key={place}
              type="button"
              aria-label={labels.item(Number(binding.keys[0] ?? 0))}
              aria-pressed={at >= 0}
              disabled={locked}
              onClick={() => dispatch({ kind: 'pick', question: question.key, option: place })}
              className={cn(OPTION, at >= 0 ? on : off)}
            >
              <KeyCaps keys={binding.keys} keep />
              <span className="flex-1 text-center">{at >= 0 ? namedWord(question, at, labels) : null}</span>
            </button>
          );
        })}
      </div>
      <div className="flex min-h-6 items-center justify-between gap-4 text-[0.75rem] text-muted">
        <span aria-live="polite">{named.length < wanted ? labels.nextNamed(namedWord(question, named.length, labels)) : null}</span>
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
      </div>
    </div>
  );
}

/**
 * A score per item: one slider per place on screen, under the same number as the item there. The one being scored is
 * marked; its digit goes to it, the arrows move it. Untouched, a slider waits at its middle, dimmed, with no number.
 */
function Scores({ question, value, keys, order, item, locked, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'multi_slider' }> }) {
  const scores = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
  const places = (keys?.bindings ?? []).filter((binding) => binding.option !== undefined);
  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label={question.label} className="grid grid-cols-1 gap-x-6 gap-y-1 @5xl:grid-cols-2">
        {places.map((binding) => {
          const place = binding.option as string;
          const score = scores[itemOf(place, order ?? '')];
          const set = typeof score === 'number';
          const active = place === item;
          return (
            <div key={place} className={cn('flex items-center gap-3 rounded-lg border px-2', active ? 'border-mark' : 'border-transparent')}>
              <KeyCaps keys={binding.keys} keep />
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
              <output aria-live="off" className="w-9 shrink-0 text-right font-mono text-base tabular-nums text-ink">
                {set ? score : null}
              </output>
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

function Scale({ question, value, keys, locked, dispatch }: QuestionProps & { question: Extract<Question, { type: 'scale' }> }) {
  const values = Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i);
  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label={question.label} className="flex gap-1.5">
        {values.map((n) => {
          const chosen = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={String(n)}
              aria-keyshortcuts={keys?.bindings.find((b) => b.value === n)?.keys.join(' ')}
              disabled={locked}
              onClick={() => dispatch({ kind: 'score', question: question.key, value: n })}
              className={cn(OPTION, 'flex-1 justify-center font-mono tabular-nums', chosen ? on : off)}
            >
              {n}
            </button>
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

/** Keys a range input moves itself with. The desk's own keys move the slider (keymap.ts); these would move it twice. */
const RANGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

function Slider({ question, value, keys, locked, dispatch }: QuestionProps & { question: Extract<Question, { type: 'slider' }> }) {
  const set = typeof value === 'number';
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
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
        <output aria-live="off" className="w-10 shrink-0 text-right font-mono text-lg tabular-nums text-ink">
          {set ? value : null}
        </output>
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

function Multi({ question, value, keys, typing, locked, labels, dispatch }: QuestionProps & { question: Extract<Question, { type: 'multi' }> }) {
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
                <KeyCaps keys={keys?.bindings.find((b) => b.option === option.key)?.keys} />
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
