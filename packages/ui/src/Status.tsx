import type { ReactNode } from 'react';
import { cn } from './cn';

export type StatusTone = 'good' | 'bad' | 'warn' | 'info' | 'neutral';

// The state of a thing: a dot and a word. The word is the meaning, the dot only carries the colour (D-051).
const TONE: Record<StatusTone, { text: string; dot: string }> = {
  good: { text: 'text-good', dot: 'bg-good' },
  bad: { text: 'text-bad', dot: 'bg-bad' },
  warn: { text: 'text-warn', dot: 'bg-warn' },
  info: { text: 'text-info', dot: 'bg-info' },
  neutral: { text: 'text-muted', dot: 'bg-muted' },
};

/** A small dot and the state in words (the children), for a table cell or a header: "Published", "Failed". */
export function Status({ tone = 'neutral', className, children }: { tone?: StatusTone; className?: string; children: ReactNode }) {
  const look = TONE[tone];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', look.text, className)}>
      <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', look.dot)} />
      {children}
    </span>
  );
}
