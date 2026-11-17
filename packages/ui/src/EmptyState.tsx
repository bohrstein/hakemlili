import type { ReactNode } from 'react';
import { cn } from './cn';
import { FrameStrip } from './FrameStrip';

/**
 * What a list, a page or a result shows when there is nothing yet, or when it could not load: what happened, and the
 * one thing to do next. An empty strip of frames stands where the content will be. `heading` is the level of the title
 * in the page outline.
 */
export function EmptyState({ title, body, action, heading = 2, className }: { title: ReactNode; body?: ReactNode; action?: ReactNode; heading?: 1 | 2 | 3; className?: string }) {
  const Heading = `h${heading}` as const;
  return (
    <div className={cn('flex flex-col items-start gap-5 py-2', className)}>
      <FrameStrip />
      <div className="flex flex-col gap-1.5">
        <Heading className={cn('text-ink', heading === 1 ? 'type-title' : 'type-heading')}>{title}</Heading>
        {body && <p className="max-w-[56ch] text-sm text-muted">{body}</p>}
      </div>
      {action}
    </div>
  );
}
