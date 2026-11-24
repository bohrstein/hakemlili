import type { ReactNode } from 'react';
import { cn } from '@hakemli/ui';
import type { Segment } from '@hakemli/core';

// The data colours of the analysis theme (D-045): the first part is the marker's violet, the second the third data
// colour, the rest an outline. A part is always named in the legend as well.
const LOOK: Record<Segment['look'], string> = {
  ink: 'bg-mark text-on-mark',
  grey: 'bg-data-3 text-on-data',
  outlined: 'border border-line-strong bg-surface text-ink',
};

/**
 * One split bar (docs/design/direction.md, "Console: results"): violet, orange, outlined, each part as wide as its share and
 * labelled inside when it has room. The legend below repeats every part for a narrow screen and a screen reader; a
 * part and its legend entry open the answers behind it.
 */
export function SplitBar({ segments, label, pickLabel, onPick }: { segments: readonly (Segment & { text: ReactNode; name: string })[]; label: string; pickLabel: (name: string) => string; onPick: (key: string) => void }) {
  const shown = segments.filter((segment) => segment.share > 0);
  return (
    <figure className="flex flex-col gap-2.5" aria-label={label}>
      <div className="flex h-11 w-full gap-px overflow-hidden" aria-hidden>
        {shown.map((segment) => (
          <button
            key={segment.key}
            type="button"
            tabIndex={-1}
            onClick={() => onPick(segment.key)}
            className={cn(
              'flex min-w-0 items-center overflow-hidden px-3 text-left text-[0.8125rem] font-medium whitespace-nowrap transition-opacity duration-100 hover:opacity-85',
              LOOK[segment.look],
            )}
            style={{ width: `${segment.share * 100}%` }}
          >
            {segment.share >= 0.2 ? segment.text : null}
          </button>
        ))}
      </div>
      <figcaption className="flex flex-wrap gap-x-1 gap-y-1 text-[0.8125rem] text-muted">
        {shown.map((segment) => (
          <button
            key={segment.key}
            type="button"
            onClick={() => onPick(segment.key)}
            aria-label={pickLabel(segment.name)}
            className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-fill hover:text-ink"
          >
            <span aria-hidden className={cn('size-2.5 shrink-0', LOOK[segment.look])} />
            {segment.text}
          </button>
        ))}
      </figcaption>
    </figure>
  );
}
