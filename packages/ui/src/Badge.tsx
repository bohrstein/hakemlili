import type { ReactNode } from 'react';
import { cn } from './cn';

export type BadgeTone = 'new' | 'neutral' | 'mark' | 'good' | 'bad' | 'warn' | 'info';

// A small square tag in capitals: the reference's "NEW" label. A tone is a word as well as a colour, always.
const TONE: Record<BadgeTone, string> = {
  new: 'bg-data-4 text-on-data',
  neutral: 'bg-fill text-ink',
  mark: 'bg-mark text-on-mark',
  good: 'bg-good/12 text-good',
  bad: 'bg-bad/12 text-bad',
  warn: 'bg-warn/12 text-warn',
  info: 'bg-info/12 text-info',
};

/** A word that tags something: new, a state, a kind. Square corners, capitals, never a button. */
export function Badge({ tone = 'neutral', className, children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
  return <span className={cn('inline-flex shrink-0 items-center px-1.5 py-0.5 text-[0.625rem] leading-[0.9375rem] font-medium tracking-wider whitespace-nowrap uppercase', TONE[tone], className)}>{children}</span>;
}
