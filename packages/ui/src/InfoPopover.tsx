'use client';

import { useId, type ReactNode } from 'react';
import { cn } from './cn';
import { InfoIcon } from './icons';

/**
 * A small info bubble a reader can hover (or tab to) to read an explanation that would otherwise live under the title
 * as a paragraph. Mouse keeps it open when moved over the balloon; keyboard opens it on focus. On a touch screen the
 * button opens an on-click panel the same way (focus-within).
 *
 * Content is `children`, so a caller may put a paragraph, a list, or both. `label` is the screen-reader name of the
 * trigger button; keep it short and action-oriented ("Help about reports").
 */
export function InfoPopover({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const bodyId = useId();
  return (
    <span className={cn('group relative inline-flex align-middle', className)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={bodyId}
        className={cn(
          'inline-flex size-6 items-center justify-center rounded-full text-muted select-none',
          'hover:bg-fill hover:text-ink',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current',
          'pointer-coarse:size-11',
        )}
      >
        <InfoIcon weight="bold" aria-hidden className="size-4" />
      </button>
      <span
        id={bodyId}
        role="tooltip"
        // A balloon under and to the right of the trigger. `pointer-events-none` lets the person move the cursor through
        // it when closed; `group-hover`/`group-focus-within` let it swallow events only while it is actually visible.
        className={cn(
          'pointer-events-none absolute top-full right-0 z-20 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-md border border-line bg-surface p-3 text-sm whitespace-normal text-ink shadow-overlay',
          'opacity-0 transition-opacity duration-100 motion-reduce:transition-none',
          'group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100',
        )}
      >
        {children}
      </span>
    </span>
  );
}
