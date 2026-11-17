'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { waveformPeaks } from '@hakemli/core';
import { PauseIcon, PlayIcon, cn } from '@hakemli/ui';
import type { MediaLabels, ViewPart } from './types';

/** Zoom shared by the items of a pair, so both show the same spot at the same size. */
export type Zoom = { on: boolean; x: number; y: number };
export const NO_ZOOM: Zoom = { on: false, x: 0.5, y: 0.5 };
export const ZOOM_SCALE = 2.5;

function zoomStyle(zoom: Zoom): CSSProperties {
  return zoom.on ? { transform: `scale(${ZOOM_SCALE})`, transformOrigin: `${zoom.x * 100}% ${zoom.y * 100}%` } : {};
}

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

/**
 * An image fitted to its box. A click zooms in at that spot, a second click zooms out; while zoomed in, the spot
 * follows the pointer. The zoom is held by the stage, so a pair zooms together. A plain `<img>`: customer media never
 * passes through an image optimiser (AGENTS.md, hard rule 3).
 */
export function ImageView({ part, labels, zoom, onZoom }: { part: ViewPart; labels: MediaLabels; zoom: Zoom; onZoom: (zoom: Zoom) => void }) {
  const [failed, setFailed] = useState(false);
  // An image can fail before the page is interactive, when no handler listens yet: look once as it mounts.
  const seen = (node: HTMLImageElement | null) => {
    if (node?.complete && node.naturalWidth === 0) setFailed(true);
  };
  if (failed || !part.src) return <Failed part={part} labels={labels} />;
  return (
    <div
      className={cn('h-full w-full overflow-hidden', zoom.on ? 'cursor-zoom-out' : 'cursor-zoom-in')}
      onClick={(event) => onZoom(zoom.on ? NO_ZOOM : { on: true, ...pointIn(event) })}
      onMouseMove={(event) => zoom.on && onZoom({ on: true, ...pointIn(event) })}
    >
      <img
        ref={seen}
        src={part.src}
        alt={part.name}
        draggable={false}
        onError={() => setFailed(true)}
        style={zoomStyle(zoom)}
        className="h-full w-full object-contain transition-transform duration-150 ease-out motion-reduce:transition-none"
      />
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
  zoom,
  audible,
  register,
}: {
  part: ViewPart;
  labels: MediaLabels;
  zoom: Zoom;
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
        style={zoomStyle(zoom)}
        className="h-full w-full object-contain transition-transform duration-150 ease-out motion-reduce:transition-none"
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
