import { cn } from '@hakemli/ui';

/**
 * A group's difference from the whole: a small bar from a centre line, to the right when it is higher and to the left
 * when it is lower, green when that is better and red when it is worse (docs/design/direction.md, "Console: results").
 * More of an answer the form marks bad is worse: `worseUp`. `ratio` is its length, 0 to 1.
 */
export function DifferenceBar({ difference, ratio, text, worseUp = false }: { difference: number | null; ratio: number; text: string; worseUp?: boolean }) {
  if (difference === null) return null;
  const width = `${Math.max(difference === 0 ? 0 : 0.15, Math.min(1, ratio) * 4.5)}rem`;
  const low = difference < 0;
  const better = low === worseUp;
  return (
    <span className="grid w-[13rem] grid-cols-2 items-center">
      <span className="flex items-center justify-end gap-1.5 pr-px">
        {low && (
          <>
            <span className={cn('font-mono text-[0.8125rem] tabular-nums', better ? 'text-good' : 'text-bad')}>{text}</span>
            <span className={cn('h-3 rounded-l-sm', better ? 'bg-good' : 'bg-bad')} style={{ width }} />
          </>
        )}
      </span>
      <span className="flex items-center gap-1.5 border-l border-line-strong py-0.5">
        {!low && (
          <>
            <span className={cn('h-3 rounded-r-sm', better ? 'bg-good' : 'bg-bad')} style={{ width }} />
            <span className={cn('font-mono text-[0.8125rem] tabular-nums', difference === 0 ? 'text-muted' : better ? 'text-good' : 'text-bad')}>{text}</span>
          </>
        )}
      </span>
    </span>
  );
}
