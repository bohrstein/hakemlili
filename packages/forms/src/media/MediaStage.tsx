'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react';
import { ITEM_SLOTS, wordDiff, type Layout } from '@hakemli/core';
import { Kbd, MagnifyingGlassIcon, SpeakerHighIcon, cn } from '@hakemli/ui';
import type { MediaController } from './controller';
import { lensGeometry, placeLens, type Probe } from './magnifier';
import { DEFAULT_PREFS, readPrefs, stepLens, stepZoom, writePrefs, type DisplayPrefs } from './prefs';
import { RATES, stepFrame, stepRate, syncPair } from './sync';
import { TextView } from './TextView';
import type { MediaLabels, Side, StageFoot, StageItems, ViewPart } from './types';
import { useTextFile } from './useTextFile';
import { AudioView, Failed, ImageView, VideoView, WipeView, type LensBind } from './views';
import { WIPE_START } from './wipe';

// A key's name, the same in every language.
const ESCAPE = 'Esc';

const NO_INPUTS: ViewPart[] = [];

/** A field of the task, as label and value. */
export type StageField = { label: string; value: string };

/** The stage's own width from which a pair or a set stands side by side (Tailwind's `@xl`): below it the items come in turn. */
export const PHONE_WIDTH = 576;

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
  /** The fields the form shows, as small chips under the inputs. */
  fields?: StageField[];
  /**
   * Makes the cards of a pair or a set targets: a click on the item at a place calls it. Each place in `foot` gets a
   * foot bar (a real button); an image's whole card is a target too, except on a phone and on touch.
   */
  onPick?: (side: Side) => void;
  foot?: Partial<Record<Side, StageFoot>>;
  /** The question the foot bars answer: they are radios (`chosen` set) of one radiogroup, named by it. */
  footLabel?: string;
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

/** Whether a click on a card's picture is a choice: not on a phone (items in turn) and not on touch, where the foot bar is the target. */
function wideEnough(element: Element): boolean {
  const width = element.closest('[data-stage]')?.clientWidth ?? 0;
  const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return width >= PHONE_WIDTH && !coarse;
}

/**
 * One item's card. With a `foot` the card is a target: its bar at the foot is a button (video, audio and text keep their
 * own clicks), and with `whole` (an image) the picture is a target too on a wide stage, outlined on hover.
 */
function Frame({ caption, marked, className, foot, whole = false, onPick, children }: { caption?: ReactNode; marked?: boolean; className?: string; foot?: StageFoot; whole?: boolean; onPick?: () => void; children: ReactNode }) {
  const target = foot !== undefined && onPick !== undefined;
  const radio = target && foot.chosen !== undefined;
  return (
    // A figure inside a radiogroup would break the group's ownership of its radios: the card is only a box then.
    <figure role={radio ? 'none' : undefined} className={cn('flex min-h-0 min-w-0 flex-col gap-2', className)}>
      {caption && <figcaption className={cn('flex items-center gap-2 font-mono text-[0.8125rem]', marked ? 'text-ink' : 'text-muted')}>{caption}</figcaption>}
      <div
        className={cn(
          'relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-fill',
          marked || foot?.chosen ? 'border-mark' : cn('border-line', target && 'has-[[data-foot]:hover]:border-line-strong', target && whole && '@xl:hover:border-line-strong'),
        )}
      >
        {target ? (
          <>
            <div
              className={cn('relative min-h-0 flex-1', whole && '@xl:cursor-pointer pointer-coarse:cursor-auto')}
              onClick={whole ? (event) => wideEnough(event.currentTarget) && onPick() : undefined}
            >
              <div className="absolute inset-0">{children}</div>
            </div>
            <button
              type="button"
              data-foot=""
              role={radio ? 'radio' : undefined}
              aria-checked={radio ? foot.chosen : undefined}
              aria-label={foot.name}
              aria-disabled={foot.countdown !== undefined || undefined}
              onClick={onPick}
              className={cn(
                'flex min-h-11 w-full shrink-0 items-center justify-center gap-2 border-t text-[0.8125rem] transition-colors duration-100 @xl:min-h-9 pointer-coarse:min-h-11',
                foot.chosen ? 'border-mark bg-mark font-medium text-on-mark' : 'border-line text-muted hover:bg-surface hover:text-ink',
              )}
            >
              {foot.countdown !== undefined ? (
                <span aria-hidden className="font-mono tabular-nums">
                  {foot.countdown}
                </span>
              ) : foot.cap ? (
                <Kbd className="pointer-coarse:hidden">{foot.cap}</Kbd>
              ) : null}
              <span>{foot.chosen ? (foot.selected ?? foot.text) : foot.text}</span>
            </button>
          </>
        ) : (
          children
        )}
      </div>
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
export function MediaStage({ layout, items, marks, active, reference, inputs: given = NO_INPUTS, fields = [], onPick, foot, footLabel, labels, controller, onOverlay, className }: StageProps) {
  const radios = Boolean(footLabel) && Object.values(foot ?? {}).some((f) => f.chosen !== undefined);
  const sides = useMemo<Side[]>(() => placesOf(layout, items), [layout, items]);
  // More than one item: what a pair and a set share (one sound at a time, players in step).
  const pair = sides.length > 1;
  // Exactly two: what only a pair does (the words only one side says, scrolling together).
  const duo = sides.length === 2;
  const part = (side: Side) => items[side] as ViewPart;
  const modality = items.a.modality;

  // The magnifier (P2-11): its remembered settings, what the pointer is over, and whether this is a touch screen.
  const [prefs, setPrefs] = useState<DisplayPrefs>(DEFAULT_PREFS);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [coarse, setCoarse] = useState(false);
  // The before/after wipe's divider (P2-12): one for all the cards, back to the middle on a new task.
  const [wipe, setWipe] = useState(WIPE_START);
  const [expanded, setExpanded] = useState<{ part: ViewPart; title: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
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

  // A new task starts from the first item, at normal speed, with no picture opened.
  const shownKey = sides.map((side) => items[side]?.src ?? items[side]?.text ?? '').join('\n');
  useEffect(() => {
    setAudible('a');
    setRate(1);
    setOverlay(null);
    setExpanded(null);
    setProbe(null);
    setWipe(WIPE_START);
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

  useEffect(() => onOverlay?.(overlay !== null || expanded !== null), [overlay, expanded, onOverlay]);

  // An edit: an image reference and image items. The toggle exists only then; while it is on, the reference is no card of
  // its own (it joins the inputs strip as a thumbnail) and each item is a wipe against it.
  const wipeable = reference?.modality === 'image' && Boolean(reference.src) && sides.every((side) => part(side).modality === 'image' && Boolean(part(side).src));
  const wiping = wipeable && prefs.beforeAfter;
  const inputs = useMemo(() => (wiping && reference ? [...given, { ...reference, role: labels.reference }] : given), [wiping, reference, given, labels.reference]);
  const hasImage = sides.some((side) => part(side).modality === 'image') || reference?.modality === 'image';
  // Touch has no hover: there the magnifier is off and a picture opens full screen instead.
  const canMagnify = hasImage && !coarse;
  // While the wipe shows, the magnifier has a setting of its own, off by default (the divider is what is dragged).
  const lensKey = wiping ? 'magnifierWipe' : 'magnifier';
  const lensOn = prefs[lensKey];
  const magnify = canMagnify && lensOn && overlay === null && expanded === null;
  const live = useRef({ prefs, magnify, probe, lensKey });
  live.current = { prefs, magnify, probe, lensKey };

  useEffect(() => {
    setPrefs(readPrefs());
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(pointer: coarse)');
    const update = () => setCoarse(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  const change = useCallback((patch: Partial<DisplayPrefs>) => {
    live.current.prefs = { ...live.current.prefs, ...patch };
    setPrefs(live.current.prefs);
    writePrefs(patch);
  }, []);
  useEffect(() => {
    if (!magnify) setProbe(null);
  }, [magnify]);

  // The wheel changes the zoom and, with Shift, the lens size, only while the pointer is over an image and the magnifier
  // is on: anywhere else it scrolls as usual. Not passive, so that it may keep the page from scrolling then.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      const now = live.current;
      if (!now.magnify || !now.probe) return;
      event.preventDefault();
      const delta = event.deltaY || event.deltaX;
      if (delta === 0) return;
      if (event.shiftKey) change({ lens: stepLens(now.prefs.lens, Math.sign(delta)) });
      else change({ zoom: stepZoom(now.prefs.zoom, Math.sign(delta)) });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [change]);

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
      ...(canMagnify ? { zoom: () => (live.current.lensKey === 'magnifierWipe' ? change({ magnifierWipe: !live.current.prefs.magnifierWipe }) : change({ magnifier: !live.current.prefs.magnifier })) } : {}),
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
      inputs: () => {
        if (inputs.length === 0) return;
        setExpanded(null);
        setOverlay((value) => (value === null ? 0 : null));
      },
      inputPrev: () => setOverlay((value) => (value === null ? null : (value - 1 + inputs.length) % inputs.length)),
      inputNext: () => setOverlay((value) => (value === null ? null : (value + 1) % inputs.length)),
      escape: () => {
        setOverlay(null);
        setExpanded(null);
      },
    });
  }, [controller, list, pair, modality, audible, inputs.length, sides, canMagnify, change]);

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

  // An item's name by place, as the lens and the expand button say it: A and B, a set's number; never a variant.
  const nameOf = (side: Side) => (!pair ? labels.a : duo ? (side === 'a' ? labels.a : labels.b) : String(sides.indexOf(side) + 1));
  const bind = (id: string, label: string): LensBind => ({ id, label, on: magnify, zoom: prefs.zoom, size: prefs.lens, probe, onProbe: setProbe });
  const expand = (item: ViewPart, label: string) => ({ onExpand: () => setExpanded({ part: item, title: label }), expandName: labels.expand(label) });

  const view = (side: Side, item: ViewPart): ReactNode => {
    switch (item.modality) {
      case 'image':
        if (wiping && reference) return <WipeView part={item} reference={reference} labels={labels} position={wipe} onPosition={setWipe} lens={bind(side, nameOf(side))} {...expand(item, nameOf(side))} />;
        return <ImageView part={item} labels={labels} lens={bind(side, nameOf(side))} {...expand(item, nameOf(side))} />;
      case 'video':
        return <VideoView part={item} labels={labels} audible={isHeard(side, { pair, audible, muted })} register={register(side)} />;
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
  const aside = (item: ViewPart, extra?: Pick<Parameters<typeof ImageView>[0], 'lens' | 'onExpand' | 'expandName'>): ReactNode => {
    switch (item.modality) {
      case 'image':
        return <ImageView part={item} labels={labels} {...extra} />;
      case 'video':
        return <VideoView part={item} labels={labels} audible={false} register={noPlayer} />;
      case 'audio':
        return <AudioView part={item} labels={labels} active={false} register={noPlayer} />;
      case 'text':
        return <InlineText part={item} labels={labels} />;
    }
  };

  const shownInput = overlay === null ? null : inputs[overlay];
  // The one full-screen view: an input (with its arrows) or a picture expanded from its card.
  const dialog = shownInput ? { part: shownInput, title: shownInput.role ?? shownInput.name, browse: true } : expanded ? { ...expanded, browse: false } : null;
  const closeDialog = () => {
    setOverlay(null);
    setExpanded(null);
  };

  return (
    // The stage is laid out by its own width, not the window's: the same in a page's column as full screen.
    <div ref={root} data-stage="" className={cn('@container h-full min-h-0', className)}>
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* The inputs and the fields are read first: a full-width strip above the items, never cut, scrolling inside. */}
      {(inputs.length > 0 || fields.length > 0) && <InputsStrip inputs={inputs} fields={fields} labels={labels} onOpen={setOverlay} />}
      <div className="relative flex min-h-0 flex-1 flex-col gap-4 @5xl:flex-row">
      {reference && !wiping && (
        // Above the items on a phone or a tablet, a reference keeps to a share of the height: the items are judged.
        <div className="flex max-h-[25%] min-h-0 shrink-0 flex-col @xl:max-h-[30%] @5xl:max-h-none @5xl:w-[26%]">
          <Frame caption={labels.reference}>{aside(reference, { lens: bind('reference', labels.reference), ...expand(reference, labels.reference) })}</Frame>
        </div>
      )}
      {/* On a phone a pair or a set is shown in turn: one item at a time at the full height, the next one showing at the
          edge, a swipe away (P2-06). From a tablet up they stand side by side. */}
      <div
        role={radios ? 'radiogroup' : undefined}
        aria-label={radios ? footLabel : undefined}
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
              foot={pair ? foot?.[side] : undefined}
              whole={part(side).modality === 'image'}
              onPick={onPick ? () => onPick(side) : undefined}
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
      {(canMagnify || wipeable) && (
        <div className="absolute top-0 right-0 z-20 flex gap-2">
          {wipeable && (
            <button
              type="button"
              aria-pressed={prefs.beforeAfter}
              onClick={() => change({ beforeAfter: !prefs.beforeAfter })}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[0.8125rem] transition-colors duration-100 pointer-coarse:min-h-11 pointer-coarse:px-3',
                prefs.beforeAfter ? 'border-mark bg-surface text-ink' : 'border-line-strong bg-surface/90 text-muted hover:text-ink',
              )}
            >
              {labels.beforeAfter}
            </button>
          )}
          {canMagnify && (
            // A pointer's tool: touch has no hover (its picture opens full screen from the card's corner).
            <button
              type="button"
              aria-pressed={lensOn}
              onClick={() => change(wiping ? { magnifierWipe: !lensOn } : { magnifier: !lensOn })}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[0.8125rem] transition-colors duration-100 pointer-coarse:hidden',
                lensOn ? 'border-mark bg-surface text-ink' : 'border-line-strong bg-surface/90 text-muted hover:text-ink',
              )}
            >
              <MagnifyingGlassIcon aria-hidden className="size-4" />
              {labels.magnifier}
              <Kbd>Z</Kbd>
            </button>
          )}
        </div>
      )}
      {rate !== 1 && (
        // In the stage's corner, not the window's: it must not cover the desk's own buttons.
        <span className="pointer-events-none absolute right-2 bottom-2 z-20 rounded-md border border-line-strong bg-surface px-2 py-1 font-mono text-[0.8125rem] text-ink" aria-live="polite">
          {String(RATES.find((value) => value === rate) ?? rate)}×
        </span>
      )}
      </div>
      {magnify && probe && <LensPanel probe={probe} zoom={prefs.zoom} size={prefs.lens} hint={labels.magnifierHint} />}
      {dialog && (
        <div role="dialog" aria-modal="true" aria-label={dialog.browse ? labels.inputs : dialog.title} className="fixed inset-0 z-30 flex flex-col gap-4 bg-canvas/95 p-6 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-4 font-mono text-[0.8125rem] text-muted">
            <span>{dialog.title}</span>
            <span className="flex items-center gap-3">
              {dialog.browse && (
                <>
                  <span>{labels.position((overlay ?? 0) + 1, inputs.length)}</span>
                  <Kbd>←</Kbd>
                  <Kbd>→</Kbd>
                </>
              )}
              <button type="button" onClick={closeDialog} className="rounded-md px-2 py-1 text-ink hover:bg-fill pointer-coarse:min-h-11 pointer-coarse:px-3">
                {labels.close} <Kbd>{ESCAPE}</Kbd>
              </button>
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-fill">
            {aside(dialog.part)}
          </div>
        </div>
      )}
    </div>
    </div>
  );
}

/** A text part shown whole (the strip's own box scrolls it, so the text is never cut). */
function InlineText({ part, labels, flow = false }: { part: ViewPart; labels: MediaLabels; flow?: boolean }) {
  const text = useText(part);
  if (text.status === 'failed') return <Failed part={part} labels={labels} />;
  if (text.status === 'loading') return <p className="p-3 text-sm text-muted">{labels.loading}</p>;
  return <TextView text={text.text} format={part.format ?? 'plain'} labels={labels} className={flow ? 'h-auto overflow-visible p-0' : undefined} />;
}

/**
 * The inputs and the fields above the stage, full width. The inputs' box keeps to about six lines (fewer on a phone) and
 * scrolls inside, with a fade while there is more below; an image is a thumbnail and the full view is a click or `I`
 * away. The fields are chips under it, at every width.
 */
function InputsStrip({ inputs, fields, labels, onOpen }: { inputs: ViewPart[]; fields: StageField[]; labels: MediaLabels; onOpen: (index: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const element = box.current;
    if (element) setMore(element.scrollHeight - element.scrollTop - element.clientHeight > 2);
  }, []);
  useEffect(() => {
    measure();
    const element = box.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    // The box and its content both change size (a text arrives, the window turns).
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    if (element.firstElementChild) watch.observe(element.firstElementChild);
    return () => watch.disconnect();
  }, [measure, inputs]);
  return (
    <aside aria-label={labels.inputs} className="flex shrink-0 flex-col gap-2">
      {inputs.length > 0 && (
        <div className="relative rounded-lg border border-line bg-fill/40">
          <div ref={box} onScroll={measure} className="max-h-24 overflow-y-auto @xl:max-h-36">
            <div className="flex flex-wrap gap-x-5 gap-y-3 p-3">
              {inputs.map((input, index) => (
                <section key={`${input.role}-${index}`} className={cn('flex min-w-0 flex-col gap-1', input.modality === 'text' ? 'flex-[1_1_20rem]' : 'shrink-0')}>
                  <h3 className="flex items-center gap-2 font-mono text-[0.75rem] text-muted">
                    <span>{input.role ?? input.name}</span>
                    {index === 0 && <Kbd className="pointer-coarse:hidden">I</Kbd>}
                    <button type="button" onClick={() => onOpen(index)} className="rounded px-1.5 py-0.5 text-muted hover:bg-fill hover:text-ink pointer-coarse:min-h-11 pointer-coarse:px-3">
                      {labels.open}
                    </button>
                  </h3>
                  {input.modality === 'text' ? (
                    <InlineText part={input} labels={labels} flow />
                  ) : (
                    <button type="button" onClick={() => onOpen(index)} className="overflow-hidden rounded-md border border-line bg-fill text-left transition-colors duration-100 hover:border-line-strong">
                      {input.modality === 'image' && input.src ? (
                        // A plain <img>: customer media never passes through an image optimiser (AGENTS.md, hard rule 3).
                        <img src={input.src} alt={input.name} className="h-14 w-auto max-w-40 object-contain" />
                      ) : (
                        <span className="block max-w-56 p-2 font-mono text-[0.75rem] break-all text-muted">{input.name}</span>
                      )}
                    </button>
                  )}
                </section>
              ))}
            </div>
          </div>
          {more && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-8 rounded-b-lg bg-linear-to-t from-canvas to-transparent" />}
        </div>
      )}
      {fields.length > 0 && (
        <dl className="flex flex-wrap gap-1.5">
          {fields.map((field) => (
            <div key={field.label} className="flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5 text-[0.75rem]">
              <dt className="text-muted">{field.label}</dt>
              <dd className="text-ink">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </aside>
  );
}

/** The lens's block (panel and hint) is at most this wide and this tall: where it goes is worked out from them. */
const HINT_WIDTH = 320;
const HINT_HEIGHT = 32;

/**
 * The lens: a panel that follows the pointer and shows the picture under it enlarged, with the picture's place named in
 * a corner and a hint under it. It samples the picture's own source again (the browser has it already; no new fetch) and
 * takes no pointer events, so the picture under it keeps hover and click. The block keeps inside the window.
 */
function LensPanel({ probe, zoom, size, hint }: { probe: Probe; zoom: number; size: number; hint: string }) {
  const lens = lensGeometry({ width: probe.width, height: probe.height, lens: size, zoom, u: probe.u, v: probe.v });
  // `fixed` is the window's unless an ancestor contains it; the anchor says where the window's corner really is.
  const anchor = useRef<HTMLSpanElement>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const box = anchor.current?.getBoundingClientRect();
    if (box) setOrigin((now) => (now.x === box.left && now.y === box.top ? now : { x: box.left, y: box.top }));
  }, []);
  const width = Math.max(lens.width, HINT_WIDTH);
  const at = placeLens({ x: probe.x, y: probe.y, width, height: lens.height + HINT_HEIGHT, vw: window.innerWidth, vh: window.innerHeight });
  return (
    <>
      <span ref={anchor} aria-hidden className="pointer-events-none fixed top-0 left-0 size-0" />
      <div aria-hidden className={cn('pointer-events-none fixed z-40 flex flex-col gap-2', at.flipped ? 'items-end' : 'items-start')} style={{ left: at.left - origin.x, top: at.top - origin.y, width }}>
        <div className="relative overflow-hidden rounded-lg border border-mark bg-canvas" style={{ width: lens.width, height: lens.height }}>
          <img src={probe.src} alt="" draggable={false} className="absolute max-w-none" style={{ left: lens.left, top: lens.top, width: lens.imageWidth, height: lens.imageHeight }} />
          <span className="absolute top-1 left-1 rounded bg-surface/90 px-1.5 py-0.5 font-mono text-[0.75rem] text-ink">{probe.label}</span>
        </div>
        <span className="rounded-md border border-line-strong bg-surface px-2 py-1 text-[0.75rem] whitespace-nowrap text-muted">{hint}</span>
      </div>
    </>
  );
}
