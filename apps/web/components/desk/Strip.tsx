import { CELL, UNDECIDED } from '@hakemli/core';
import { cn } from '@hakemli/ui';

/** What a cell's character looks like: undecided is the empty track; a decision is filled, by tone when it has one. */
const LOOK: Record<string, string> = {
  // Quiet, but seen on the surface and on the row the keyboard is on alike.
  [UNDECIDED]: 'bg-line-strong/45',
  [CELL.good]: 'bg-good',
  [CELL.bad]: 'bg-bad',
  [CELL.neutral]: 'bg-muted',
  [CELL.decided]: 'bg-ink',
};

/**
 * A group as a strip of cells, one per task in order (core's `boardCells`). Colour is never the only sign: the counts
 * beside the strip say the same, and the strip names itself for a screen reader.
 */
export function Strip({ cells, label }: { cells: string; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex h-2.5 w-full gap-px overflow-hidden rounded-[3px]">
      {[...cells].map((cell, index) => (
        <span key={index} className={cn('min-w-px flex-1', LOOK[cell] ?? LOOK[CELL.decided])} />
      ))}
    </div>
  );
}
