'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react';
import { ITEM_SLOTS, wordDiff, type Layout } from '@hakemli/core';
import { Kbd, SpeakerHighIcon, cn } from '@hakemli/ui';
import type { MediaController } from './controller';
import { RATES, stepFrame, stepRate, syncPair } from './sync';
import { TextView } from './TextView';
import type { MediaLabels, Side, StageItems, ViewPart } from './types';
import { useTextFile } from './useTextFile';
import { AudioView, Failed, ImageView, NO_ZOOM, VideoView, type Zoom } from './views';

// A key's name, the same in every language.
const ESCAPE = 'Esc';

export type StageProps = {
  layout: Layout;
  /**
   * The judged item, in a pair the two items, in a set up to eight: one output part each, by place (`a` is shown first).
   */
  items: StageItems;
  /** A word shown on an item, by place: what a ranking or a best-worst has named it ("1.", "Best"). */
  marks?: Partial<Record<Side, string>>;
  /** The item being answered now, by place: a score per item's. */
  active?: Side;
  /** The input pinned beside the items (a reference preset). */
  reference?: ViewPart;
  /** The inputs the form shows, in order, each with its role. */
  inputs?: ViewPart[];
  labels: MediaLabels;
  controller: MediaController;
  /** Told when the inputs viewer opens or closes, so the desk can give it the keys. */
  onOverlay?: (open: boolean) => void;
  className?: string;
};

/**
 * Whose sound is heard: a single item's, unless muted; among several only the chosen one's, so two soundtracks never
 * play over each other. (`pair` is true for a pair and for a set.)
 */
export function isHeard(side: Side, { pair, audible, muted }: { pair: boolean; audible: Side; muted: boolean }): boolean {
  return !muted && (!pair || audible === side);
}

/** A text part's text, inline or read from its file. */
function useText(part: ViewPart | undefined): { status: 'ready' | 'loading' | 'failed' | 'none'; text: string } {
  const file = useTextFile(part?.modality === 'text' && part.text === undefined ? part.src : undefined);
  if (!part || part.modality !== 'text') return { status: 'none', text: '' };
  if (part.text !== undefined) return { status: 'ready', text: part.text };
  return { status: file.status === 'ready' ? 'ready' : file.status === 'failed' ? 'failed' : 'loading', text: file.text };
}

function Frame({ caption, marked, className, children }: { caption?: ReactNode; marked?: boolean; className?: string; children: ReactNode }) {
  return (
    <figure className={cn('flex min-h-0 min-w-0 flex-col gap-2', className)}>
      {caption && <figcaption className={cn('flex items-center gap-2 font-mono text-[0.8125rem]', marked ? 'text-ink' : 'text-muted')}>{caption}</figcaption>}
      <div className={cn('relative min-h-0 flex-1 overflow-hidden rounded-xl border bg-fill', marked ? 'border-mark' : 'border-line')}>{children}</div>
    </figure>
  );
}

/** The places a stage shows: one for a single item, two for a pair, as many as there are items for a set. */
function placesOf(layout: Layout, items: StageItems): Side[] {
  if (layout === 'single' || items.b === undefined) return ['a'];
  if (layout === 'pair') return ['a', 'b'];
  return ITEM_SLOTS.filter((slot) => items[slot] !== undefined);
}

/** The grid a set is laid out on: two across up to four items, three up to six, four beyond; a phone keeps to two. */
/** A set's grid from a tablet up; below that it slides. */
const SET_GRID: Record<number, string> = { 3: '@xl:grid-cols-3', 4: '@xl:grid-cols-2', 5: '@xl:grid-cols-3', 6: '@xl:grid-cols-3', 7: '@xl:grid-cols-4', 8: '@xl:grid-cols-4' };

/**
 * The media of one task, fitted to the room it is given (it never makes the page scroll): one item, a pair or a set, an
 * optional reference beside them, and the inputs the form shows. Several videos play in step, images zoom together,
 * sound is heard from one item at a time; a pair of texts scrolls together and highlights what only one side says. The
 * keyboard reaches all of it through `controller` (keymap.ts in core decides the keys).
 */
export function MediaStage({ layout, items, marks, active, reference, inputs = [], labels, controller, onOverlay, className }: StageProps) {
  const sides = useMemo<Side[]>(() => placesOf(layout, items), [layout, items]);
  // More than one item: what a pair and a set share (one sound at a time, players in step).
  const pair = sides.length > 1;
  // Exactly two: what only a pair does (the words only one side says, scrolling together).
  const duo = sides.length === 2;
  const part = (side: Side) => items[side] as ViewPart;
  const modality = items.a.modality;

  const [zoom, setZoom] = useState<Zoom>(NO_ZOOM);
  // The side whose sound is heard: in a pair only one plays sound at a time.
  const [audible, setAudible] = useState<Side>('a');
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [overlay, setOverlay] = useState<number | null>(null);
  const players = useRef<Partial<Record<Side, HTMLMediaElement | null>>>({});
  const [ready, setReady] = useState(0);

  // One registering function per place, the same one every render, so a player is not registered again and again.
  const registers = useMemo(
    () =>
      Object.fromEntries(
        ITEM_SLOTS.map((slot) => [
          slot,
          (element: HTMLMediaElement | null) => {
            players.current[slot] = element;
            setReady((n) => n + 1);
          },
        ]),
      ) as Record<Side, (element: HTMLMediaElement | null) => void>,
    [],
  );
  const register = (side: Side) => registers[side];

  // A new task starts from the first item, unzoomed, at normal speed.
  const shownKey = sides.map((side) => items[side]?.src ?? items[side]?.text ?? '').join('\n');
  useEffect(() => {
    setZoom(NO_ZOOM);
    setAudible('a');
    setRate(1);
    setOverlay(null);
  }, [shownKey]);

  // Several videos play in step: each follows the first. Audio does not: it is heard in turn.
  useEffect(() => {
    const [first, ...others] = sides.map((side) => players.current[side]);
    if (!pair || modality !== 'video' || !first || others.some((player) => !player)) return;
    const undo = others.map((other) => syncPair(first, other as HTMLMediaElement));
    return () => undo.forEach((stop) => stop());
  }, [pair, modality, ready, sides]);

  useEffect(() => {
    for (const element of Object.values(players.current)) if (element) element.playbackRate = rate;
  }, [rate, ready]);

  useEffect(() => onOverlay?.(overlay !== null), [overlay, onOverlay]);

  const list = useCallback(() => sides.map((side) => players.current[side]).filter((p): p is HTMLMediaElement => Boolean(p)), [sides]);

  useEffect(() => {
    const heard = (): HTMLMediaElement | null | undefined => players.current[pair ? audible : 'a'];
    const each = (fn: (element: HTMLMediaElement) => void) => list().forEach(fn);
    const play = (element: HTMLMediaElement) => void element.play().catch(() => undefined);
    const toggle = (element: HTMLMediaElement | null | undefined) => {
      if (!element) return;
      if (element.paused) play(element);
      else element.pause();
    };
    return controller.attach({
      togglePlay: () => {
        if (modality === 'audio' && pair) {
          toggle(heard());
          return;
        }
        // Synced players follow the first; a single item has only the first.
        toggle(list()[0]);
      },
      restart: () =>
        each((element) => {
          element.currentTime = 0;
          if (modality !== 'audio' || !pair || element === heard()) play(element);
        }),
      mute: () => setMuted((value) => !value),
      zoom: () => setZoom((value) => (value.on ? NO_ZOOM : { on: true, x: 0.5, y: 0.5 })),
      switch: () => {
        if (!pair) return;
        // The next item in turn: a pair's other side, a set's next place and round again.
        const next: Side = sides[(sides.indexOf(audible) + 1) % sides.length] as Side;
        if (modality === 'audio') {
          // Heard in turn: the other side picks up from the same moment.
          const from = players.current[audible];
          const to = players.current[next];
          if (from && to) {
            const playing = !from.paused;
            from.pause();
            to.currentTime = Math.min(from.currentTime, Number.isFinite(to.duration) ? to.duration : from.currentTime);
            if (playing) play(to);
          }
        }
        setAudible(next);
      },
      frameBack: () =>
        each((element) => {
          element.pause();
          element.currentTime = stepFrame(element.currentTime, -1);
        }),
      frameForward: () =>
        each((element) => {
          element.pause();
          element.currentTime = stepFrame(element.currentTime, 1);
        }),
      slower: () => setRate((value) => stepRate(value, -1)),
      faster: () => setRate((value) => stepRate(value, 1)),
      inputs: () => (inputs.length > 0 ? setOverlay((value) => (value === null ? 0 : null)) : undefined),
      inputPrev: () => setOverlay((value) => (value === null ? null : (value - 1 + inputs.length) % inputs.length)),
      inputNext: () => setOverlay((value) => (value === null ? null : (value + 1) % inputs.length)),
      escape: () => setOverlay(null),
    });
  }, [controller, list, pair, modality, audible, inputs.length, sides]);

  const textA = useText(items.a);
  const textB = useText(duo ? items.b : undefined);
  const diff = useMemo(
    () => (duo && modality === 'text' && textA.status === 'ready' && textB.status === 'ready' && items.a.format !== 'markdown' ? wordDiff(textA.text, textB.text) : null),
    [duo, modality, textA.status, textA.text, textB.status, textB.text, items.a.format],
  );

  // A text pair scrolls together, by share of its length, so differing lengths still line up.
  const scrollers = useRef<Partial<Record<Side, HTMLDivElement | null>>>({});
  const following = useRef<Side | null>(null);
  const onScroll = (side: Side) => (event: UIEvent<HTMLDivElement>) => {
    if (!duo || following.current === side) {
      following.current = null;
      return;
    }
    const source = event.currentTarget;
    const target = scrollers.current[side === 'a' ? 'b' : 'a'];
    if (!target) return;
    const share = source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight);
    following.current = side === 'a' ? 'b' : 'a';
    target.scrollTop = share * (target.scrollHeight - target.clientHeight);
  };

  const view = (side: Side, item: ViewPart): ReactNode => {
    switch (item.modality) {
      case 'image':
        return <ImageView part={item} labels={labels} zoom={zoom} onZoom={setZoom} />;
      case 'video':
        return <VideoView part={item} labels={labels} zoom={zoom} audible={isHeard(side, { pair, audible, muted })} register={register(side)} />;
      case 'audio':
        return <AudioView part={item} labels={labels} active={pair && audible === side} onActivate={pair ? () => setAudible(side) : undefined} register={register(side)} />;
      case 'text': {
        // A set's texts stand side by side, each read on its own; a pair's are compared word by word.
        if (!duo && side !== 'a') return <InlineText part={item} labels={labels} />;
        const text = side === 'a' ? textA : textB;
        if (text.status === 'failed') return <Failed part={item} labels={labels} />;
        if (text.status === 'loading') return <p className="p-5 text-sm text-muted">{labels.loading}</p>;
        return (
          <TextView
            ref={(node) => {
              scrollers.current[side] = node;
            }}
            text={text.text}
            format={item.format ?? 'plain'}
            pieces={diff ? diff[side === 'a' ? 'a' : 'b'] : undefined}
            labels={labels}
            onScroll={onScroll(side)}
          />
        );
      }
    }
  };

  // The reference and the inputs viewer show media of their own: not part of the pair, never synced, never heard.
  const noPlayer = useCallback(() => undefined, []);
  const aside = (item: ViewPart): ReactNode => {
    switch (item.modality) {
      case 'image':
        return <ImageView part={item} labels={labels} zoom={NO_ZOOM} onZoom={() => undefined} />;
      case 'video':
        return <VideoView part={item} labels={labels} zoom={NO_ZOOM} audible={false} register={noPlayer} />;
      case 'audio':
        return <AudioView part={item} labels={labels} active={false} register={noPlayer} />;
      case 'text':
        return <InlineText part={item} labels={labels} />;
    }
  };

  const shownInput = overlay === null ? null : inputs[overlay];

  return (
    // The stage is laid out by its own width, not the window's: the same in a page's column as full screen.
    <div className={cn('@container h-full min-h-0', className)}>
    <div className="flex h-full min-h-0 flex-col gap-4 @5xl:flex-row">
      {reference && (
        // Above the items on a phone or a tablet, a reference keeps to a share of the height: the items are judged.
        <div className="flex max-h-[25%] min-h-0 shrink-0 flex-col @xl:max-h-[30%] @5xl:max-h-none @5xl:w-[26%]">
          <Frame caption={labels.reference}>{aside(reference)}</Frame>
        </div>
      )}
      {/* On a phone a pair or a set is shown in turn: one item at a time at the full height, the next one showing at the
          edge, a swipe away (P2-06). From a tablet up they stand side by side. */}
      <div
        className={cn(
          'min-h-0 flex-1 gap-4',
          !pair ? 'grid grid-cols-1' : cn('flex snap-x snap-mandatory overflow-x-auto @xl:grid @xl:overflow-visible', duo ? '@xl:grid-cols-2' : cn('@xl:auto-rows-fr', SET_GRID[sides.length])),
        )}
      >
        {sides.map((side, place) => {
          const heard = pair && (modality === 'audio' || modality === 'video') && isHeard(side, { pair, audible, muted });
          return (
            <Frame
              key={side}
              className={pair ? 'w-[85%] shrink-0 snap-center @xl:w-auto' : undefined}
              // The item being answered is marked; without one (a ranking), every item that has its word is.
              marked={(pair && modality === 'audio' && audible === side) || (active !== undefined ? active === side : Boolean(marks?.[side]))}
              caption={
                pair ? (
                  <>
                    {/* A pair's sides are A and B; a set's items are their numbers, the keys that pick them. */}
                    {duo ? <span>{side === 'a' ? labels.a : labels.b}</span> : <Kbd>{String(place + 1)}</Kbd>}
                    {marks?.[side] && <span className="rounded bg-mark px-1.5 py-0.5 font-sans text-[0.75rem] font-medium text-on-mark">{marks[side]}</span>}
                    {heard && <SpeakerHighIcon aria-label={labels.audible} weight="fill" className="size-3.5 text-mark" />}
                  </>
                ) : undefined
              }
            >
              {view(side, part(side))}
            </Frame>
          );
        })}
      </div>
      {/* On a phone the inputs keep to a short strip under the items; the full view is one key (I) or tap away. */}
      {inputs.length > 0 && (
        <aside aria-label={labels.inputs} className="flex max-h-16 min-h-0 shrink-0 flex-col gap-3 overflow-y-auto @xl:max-h-28 @5xl:max-h-none @5xl:w-72">
          {inputs.map((input, index) => (
            <section key={`${input.role}-${index}`} className="flex flex-col gap-1.5">
              <h3 className="flex items-center justify-between gap-2 font-mono text-[0.75rem] text-muted">
                <span>{input.role ?? input.name}</span>
                {index === 0 && <Kbd>I</Kbd>}
              </h3>
              <button type="button" onClick={() => setOverlay(index)} className="overflow-hidden rounded-lg border border-line bg-fill text-left transition-colors duration-100 hover:border-line-strong">
                {input.modality === 'text' ? (
                  <InlineText part={input} labels={labels} clamp />
                ) : input.modality === 'image' && input.src ? (
                  // A plain <img>: customer media never passes through an image optimiser (AGENTS.md, hard rule 3).
                  <img src={input.src} alt={input.name} className="max-h-40 w-full object-contain" />
                ) : (
                  <span className="block p-3 font-mono text-[0.75rem] break-all text-muted">{input.name}</span>
                )}
              </button>
            </section>
          ))}
        </aside>
      )}
      {rate !== 1 && (
        <span className="pointer-events-none fixed right-4 bottom-4 z-20 rounded-md border border-line-strong bg-surface px-2 py-1 font-mono text-[0.8125rem] text-ink" aria-live="polite">
          {String(RATES.find((value) => value === rate) ?? rate)}×
        </span>
      )}
      {shownInput && (
        <div role="dialog" aria-modal="true" aria-label={labels.inputs} className="fixed inset-0 z-30 flex flex-col gap-4 bg-canvas/95 p-6 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-4 font-mono text-[0.8125rem] text-muted">
            <span>{shownInput.role ?? shownInput.name}</span>
            <span className="flex items-center gap-3">
              <span>{labels.position((overlay ?? 0) + 1, inputs.length)}</span>
              <Kbd>←</Kbd>
              <Kbd>→</Kbd>
              <button type="button" onClick={() => setOverlay(null)} className="rounded-md px-2 py-1 text-ink hover:bg-fill">
                {labels.close} <Kbd>{ESCAPE}</Kbd>
              </button>
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-fill">
            {aside(shownInput)}
          </div>
        </div>
      )}
    </div>
    </div>
  );
}

/** A text input shown whole, or clamped to a few lines in the inputs list. */
function InlineText({ part, labels, clamp = false }: { part: ViewPart; labels: MediaLabels; clamp?: boolean }) {
  const text = useText(part);
  if (text.status === 'failed') return <Failed part={part} labels={labels} />;
  if (text.status === 'loading') return <p className="p-3 text-sm text-muted">{labels.loading}</p>;
  return clamp ? (
    <p className="line-clamp-5 p-3 text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-ink">{text.text}</p>
  ) : (
    <TextView text={text.text} format={part.format ?? 'plain'} labels={labels} />
  );
}
