'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { waveformPeaks } from '@hakemli/core';
import { ArrowsOutIcon, PauseIcon, PlayIcon, cn } from '@hakemli/ui';
import { fitRect, lensGeometry, type Box, type Probe } from './magnifier';
import type { MediaLabels, ViewPart } from './types';
import { stepWipe, wipeFromPointer } from './wipe';

/** Where the pointer is inside the element, from 0 to 1 each way. */
function pointIn(event: MouseEvent<HTMLElement>): { x: number; y: number } {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)) };
}

export function Failed({ part, labels }: { part: ViewPart; labels: MediaLabels }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm">
      <span className="font-mono text-[0.75rem] break-all text-muted">{part.name}</span>
      <span className="text-bad">{labels.mediaFailed}</span>
      {part.src && (
        <a href={part.src} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-4">
          {labels.open}
        </a>
      )}
    </div>
  );
}

/** What an image on the stage needs to take part in the magnifier: who it is, and what the pointer is over right now. */
export type LensBind = {
  id: string;
  /** Its name by place, shown on the lens ("A", "3", the reference's word). */
  label: string;
  on: boolean;
  zoom: number;
  size: number;
  probe: Probe | null;
  onProbe: (probe: Probe | null) => void;
};

/** The size of an element, kept up to date. */
function useBox(ref: { current: HTMLElement | null }): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [ref]);
  return box;
}

/**
 * An image fitted to its box. A click does not zoom (it belongs to the card, which may be a target). With the magnifier on
 * (`lens`) the pointer over it is reported as a point of the picture itself, letterboxing left out, and the rectangle
 * of the region the lens samples is drawn on it, at the same relative spot on every image of the stage. `onExpand` adds
 * a button that opens the picture full screen (touch). A plain `<img>`: customer media never passes through an image
 * optimiser (AGENTS.md, hard rule 3).
 */
export function ImageView({ part, labels, lens, onExpand, expandName }: { part: ViewPart; labels: MediaLabels; lens?: LensBind; onExpand?: () => void; expandName?: string }) {
  const [failed, setFailed] = useState(false);
  const [natural, setNatural] = useState<Box | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const box = useBox(frame);
  // An image can fail before the page is interactive, when no handler listens yet: look once as it mounts.
  const seen = (node: HTMLImageElement | null) => {
    if (!node?.complete) return;
    if (node.naturalWidth === 0) setFailed(true);
    else setNatural((now) => (now?.width === node.naturalWidth && now.height === node.naturalHeight ? now : { width: node.naturalWidth, height: node.naturalHeight }));
  };
  if (failed || !part.src) return <Failed part={part} labels={labels} />;
  const src = part.src;
  const on = Boolean(lens?.on);
  const content = box && natural ? fitRect(box, natural) : null;

  const move = (event: PointerEvent<HTMLElement>) => {
    if (!lens || !on || event.pointerType === 'touch' || !frame.current || !natural) return;
    const outer = frame.current.getBoundingClientRect();
    const inside = fitRect({ width: outer.width, height: outer.height }, natural);
    const u = (event.clientX - outer.left - inside.left) / inside.width;
    const v = (event.clientY - outer.top - inside.top) / inside.height;
    // On the bars around a picture there is nothing to magnify.
    if (u < 0 || u > 1 || v < 0 || v > 1) {
      if (lens.probe?.id === lens.id) lens.onProbe(null);
      return;
    }
    lens.onProbe({ id: lens.id, label: lens.label, src, u, v, width: inside.width, height: inside.height, x: event.clientX, y: event.clientY });
  };

  // The region the lens samples, drawn here too: on the hovered image and, at the same relative spot, on the others.
  const probe = lens?.probe;
  const region = on && probe && content ? lensGeometry({ width: probe.width, height: probe.height, lens: lens?.size ?? 0, zoom: lens?.zoom ?? 1, u: probe.u, v: probe.v }) : null;

  return (
    <div ref={frame} className="relative h-full w-full overflow-hidden" onPointerMove={move} onPointerLeave={() => lens?.probe?.id === lens?.id && lens?.onProbe(null)}>
      <img
        ref={seen}
        src={src}
        alt={part.name}
        draggable={false}
        onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
      {region && content && (
        <span
          aria-hidden
          className="pointer-events-none absolute border border-mark"
          style={{
            left: content.left + (region.cu - region.fw / 2) * content.width,
            top: content.top + (region.cv - region.fh / 2) * content.height,
            width: region.fw * content.width,
            height: region.fh * content.height,
          }}
        />
      )}
      {onExpand && (
        <button
          type="button"
          aria-label={expandName}
          // Inside a card that is a target: opening the picture is not a choice.
          onClick={(event) => {
            event.stopPropagation();
            onExpand();
          }}
          className="absolute right-2 bottom-2 z-10 inline-flex size-8 items-center justify-center rounded-md border border-line-strong bg-surface/90 text-muted transition-colors duration-100 hover:text-ink pointer-coarse:size-11"
        >
          <ArrowsOutIcon aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * An edit's item against its reference in one box: the reference on the left of a vertical divider, the item on the right,
 * both fitted the same way (`object-contain` in the same box, so they letterbox alike). `position` (0 to 100) is the
 * stage's, so every card's divider moves together. Only the handle drags (pointer capture; `pan-y` leaves vertical
 * gestures to the page) and it is a slider for the keyboard; a click on it never reaches the card, so it never chooses.
 * The magnifier samples whichever picture lies under the pointer, and draws its region over the item's fit.
 */
export function WipeView(props: WipeProps) {
  // Without a reference there is nothing to wipe against: the item alone, as a plain picture (never a crash).
  const { reference, ...rest } = props;
  return reference ? <Wipe {...rest} reference={reference} /> : <ImageView part={rest.part} labels={rest.labels} lens={rest.lens} onExpand={rest.onExpand} expandName={rest.expandName} />;
}

type WipeProps = { part: ViewPart; reference?: ViewPart; labels: MediaLabels; position: number; onPosition: (position: number) => void; lens?: LensBind; onExpand?: () => void; expandName?: string };

function Wipe({ part, reference, labels, position, onPosition, lens, onExpand, expandName }: WipeProps & { reference: ViewPart }) {
  const [failed, setFailed] = useState(false);
  const [naturals, setNaturals] = useState<{ item: Box | null; before: Box | null }>({ item: null, before: null });
  const frame = useRef<HTMLDivElement>(null);
  const box = useBox(frame);
  const dragging = useRef(false);
  const seen = (which: 'item' | 'before') => (node: HTMLImageElement | null) => {
    if (!node?.complete) return;
    if (node.naturalWidth === 0) setFailed(true);
    else setNaturals((now) => (now[which]?.width === node.naturalWidth && now[which]?.height === node.naturalHeight ? now : { ...now, [which]: { width: node.naturalWidth, height: node.naturalHeight } }));
  };
  if (failed || !part.src || !reference.src) return <Failed part={part} labels={labels} />;
  const on = Boolean(lens?.on);
  const content = box && naturals.item ? fitRect(box, naturals.item) : null;

  const move = (event: PointerEvent<HTMLElement>) => {
    if (!lens || !on || event.pointerType === 'touch' || !frame.current) return;
    const outer = frame.current.getBoundingClientRect();
    // Left of the divider is the reference, right of it the item.
    const before = (event.clientX - outer.left) / outer.width < position / 100;
    const natural = before ? naturals.before : naturals.item;
    const source = before ? reference : part;
    if (!natural || !source.src) return;
    const inside = fitRect({ width: outer.width, height: outer.height }, natural);
    const u = (event.clientX - outer.left - inside.left) / inside.width;
    const v = (event.clientY - outer.top - inside.top) / inside.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) {
      if (lens.probe?.id === lens.id) lens.onProbe(null);
      return;
    }
    lens.onProbe({ id: lens.id, label: before ? labels.reference : lens.label, src: source.src, u, v, width: inside.width, height: inside.height, x: event.clientX, y: event.clientY });
  };
  const probe = lens?.probe;
  const region = on && probe && content ? lensGeometry({ width: probe.width, height: probe.height, lens: lens?.size ?? 0, zoom: lens?.zoom ?? 1, u: probe.u, v: probe.v }) : null;

  const drag = (event: PointerEvent<HTMLElement>) => {
    if (!dragging.current || !frame.current) return;
    const outer = frame.current.getBoundingClientRect();
    onPosition(wipeFromPointer(event.clientX, outer.left, outer.width));
  };
  const release = (event: PointerEvent<HTMLElement>) => {
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div ref={frame} className="relative h-full w-full overflow-hidden" onPointerMove={move} onPointerLeave={() => lens?.probe?.id === lens?.id && lens?.onProbe(null)}>
      <img
        ref={seen('item')}
        src={part.src}
        alt={part.name}
        draggable={false}
        onLoad={(event) => {
          // Read now: the updater runs later, when the event's currentTarget is already null.
          const loaded = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight };
          setNaturals((now) => ({ ...now, item: loaded }));
        }}
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
      <img
        ref={seen('before')}
        src={reference.src}
        alt={reference.name}
        draggable={false}
        onLoad={(event) => {
          // Read now: the updater runs later, when the event's currentTarget is already null.
          const loaded = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight };
          setNaturals((now) => ({ ...now, before: loaded }));
        }}
        onError={() => setFailed(true)}
        className="absolute inset-0 h-full w-full object-contain"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      />
      <span className="pointer-events-none absolute top-2 left-2 rounded bg-surface/90 px-1.5 py-0.5 font-mono text-[0.75rem] text-ink">{labels.before}</span>
      <span className="pointer-events-none absolute top-2 right-2 rounded bg-surface/90 px-1.5 py-0.5 font-mono text-[0.75rem] text-ink">{labels.after}</span>
      {region && content && (
        <span
          aria-hidden
          className="pointer-events-none absolute border border-mark"
          style={{
            left: content.left + (region.cu - region.fw / 2) * content.width,
            top: content.top + (region.cv - region.fh / 2) * content.height,
            width: region.fw * content.width,
            height: region.fh * content.height,
          }}
        />
      )}
      <div
        role="slider"
        tabIndex={0}
        data-wipe-handle=""
        aria-label={labels.wipeHandle}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
        // The handle alone drags and alone is clickable-through: a click on it never chooses the card.
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => {
          event.stopPropagation();
          dragging.current = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag(event);
        }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            onPosition(stepWipe(position, event.key === 'ArrowRight' ? 1 : -1, event.shiftKey));
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            onPosition(event.key === 'Home' ? 0 : 100);
          }
        }}
        className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-ew-resize touch-pan-y items-center justify-center outline-none pointer-coarse:w-11"
        style={{ left: `${position}%` }}
      >
        <span aria-hidden className="absolute inset-y-0 w-0.5 bg-mark" />
        <span aria-hidden className="relative flex size-7 items-center justify-center rounded-full border border-mark bg-mark font-mono text-[0.75rem] text-on-mark group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ink pointer-coarse:size-10">
          ↔
        </span>
      </div>
      {onExpand && (
        <button
          type="button"
          aria-label={expandName}
          onClick={(event) => {
            event.stopPropagation();
            onExpand();
          }}
          className="absolute right-2 bottom-2 z-10 inline-flex size-8 items-center justify-center rounded-md border border-line-strong bg-surface/90 text-muted transition-colors duration-100 hover:text-ink pointer-coarse:size-11"
        >
          <ArrowsOutIcon aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * A video that loops, with the browser's own controls (they work with a keyboard and a screen reader). The stage keeps
 * the element to play, pause, seek and sync it; `audible` says whether this one's sound is heard.
 */
export function VideoView({
  part,
  labels,
  audible,
  register,
}: {
  part: ViewPart;
  labels: MediaLabels;
  audible: boolean;
  register: (element: HTMLVideoElement | null) => void;
}) {
  const [failed, setFailed] = useState(false);
  const element = useRef<HTMLVideoElement | null>(null);
  // Stable, so React does not hand the element over again on every render (the stage syncs on it).
  const ref = useCallback(
    (node: HTMLVideoElement | null) => {
      element.current = node;
      if (node?.error) setFailed(true);
      register(node);
    },
    [register],
  );
  useEffect(() => {
    if (element.current) element.current.muted = !audible;
  }, [audible]);
  if (failed || !part.src) return <Failed part={part} labels={labels} />;
  return (
    <div className="h-full w-full overflow-hidden bg-canvas">
      <video
        ref={ref}
        src={part.src}
        aria-label={part.name}
        controls
        loop
        playsInline
        muted={!audible}
        preload="auto"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </div>
  );
}

/** Seconds as m:ss. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Bars of the waveform; more on a wide box would only blur together. */
const BARS = 160;
/** A file larger than this is played without a waveform: decoding it would hold too much in memory. */
const MAX_WAVEFORM_BYTES = 25_000_000;

/**
 * A player with the sound's outline (docs/product/content-model.md: "Player with waveform"). The outline needs the
 * file's bytes, so it depends on the bucket's CORS rule; without them the sound still plays and the outline says so.
 * A click on the outline seeks. `active` marks the side being heard in a pair, which plays in turn.
 */
export function AudioView({
  part,
  labels,
  active,
  onActivate,
  register,
}: {
  part: ViewPart;
  labels: MediaLabels;
  active: boolean;
  onActivate?: () => void;
  register: (element: HTMLAudioElement | null) => void;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [noOutline, setNoOutline] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState({ at: 0, length: 0, playing: false });
  const ref = useCallback(
    (node: HTMLAudioElement | null) => {
      audio.current = node;
      register(node);
    },
    [register],
  );

  useEffect(() => {
    if (!part.src) return;
    const controller = new AbortController();
    (async () => {
      const response = await fetch(part.src as string, { signal: controller.signal });
      const size = Number(response.headers.get('content-length') ?? '0');
      if (!response.ok || size > MAX_WAVEFORM_BYTES) throw new Error('unreadable');
      const context = new AudioContext();
      try {
        const decoded = await context.decodeAudioData(await response.arrayBuffer());
        setPeaks(waveformPeaks(decoded.getChannelData(0), BARS));
      } finally {
        void context.close();
      }
    })().catch(() => {
      if (!controller.signal.aborted) setNoOutline(true);
    });
    return () => controller.abort();
  }, [part.src]);

  if (failed || !part.src) return <Failed part={part} labels={labels} />;

  const share = time.length > 0 ? time.at / time.length : 0;
  const update = () => {
    const element = audio.current;
    if (element) setTime({ at: element.currentTime, length: element.duration || 0, playing: !element.paused });
  };
  const bars: ReactNode = (peaks ?? new Array<number>(BARS).fill(0.04)).map((peak, index) => {
    const height = Math.max(2, peak * 92);
    return <rect key={index} x={index + 0.15} y={50 - height / 2} width={0.7} height={height} rx={0.3} />;
  });

  return (
    <div className="flex h-full w-full flex-col justify-center gap-3 p-5">
      <audio
        ref={ref}
        src={part.src}
        preload="auto"
        onError={() => setFailed(true)}
        onTimeUpdate={update}
        onLoadedMetadata={update}
        onPlay={update}
        onPause={update}
        className="hidden"
      />
      <div
        role="slider"
        tabIndex={-1}
        aria-label={part.name}
        aria-valuemin={0}
        aria-valuemax={Math.round(time.length)}
        aria-valuenow={Math.round(time.at)}
        className={cn('relative h-28 cursor-pointer rounded-lg', active ? 'text-mark' : 'text-ink')}
        onClick={(event) => {
          const element = audio.current;
          if (!element || !Number.isFinite(element.duration)) return;
          onActivate?.();
          element.currentTime = pointIn(event).x * element.duration;
        }}
      >
        {/* The part already played is drawn solid, the rest faint: one outline, two layers. */}
        <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full fill-current opacity-30">
          {bars}
        </svg>
        <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full fill-current" style={{ clipPath: `inset(0 ${(1 - share) * 100}% 0 0)` }}>
          {bars}
        </svg>
      </div>
      <div className="flex items-center gap-3 text-[0.8125rem]">
        <button
          type="button"
          aria-label={time.playing ? labels.pause : labels.play}
          onClick={() => {
            const element = audio.current;
            if (!element) return;
            onActivate?.();
            if (element.paused) void element.play().catch(() => undefined);
            else element.pause();
          }}
          className="inline-flex size-9 items-center justify-center rounded-full border border-line-strong text-ink transition-colors duration-100 hover:bg-fill"
        >
          {time.playing ? <PauseIcon aria-hidden weight="fill" className="size-4" /> : <PlayIcon aria-hidden weight="fill" className="size-4" />}
        </button>
        <span className="font-mono text-muted tabular-nums">
          {clock(time.at)} / {clock(time.length)}
        </span>
        {noOutline && <span className="text-muted">{labels.noWaveform}</span>}
      </div>
    </div>
  );
}
