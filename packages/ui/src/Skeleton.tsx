import { cn } from './cn';

/**
 * A placeholder in the shape of what is loading. Size it with classes (`h-10 w-40`). It is hidden from screen readers:
 * mark the region that is loading with `aria-busy` and a label instead.
 */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn('block animate-pulse rounded-lg bg-line', className)} />;
}

/** Lines of text that are loading; the last one is shorter, like a paragraph's. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden className={cn('flex flex-col gap-2.5', className)}>
      {Array.from({ length: Math.max(1, lines) }, (_, i) => (
        <Skeleton key={i} className={cn('h-3 rounded-full', i === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full')} />
      ))}
    </span>
  );
}
