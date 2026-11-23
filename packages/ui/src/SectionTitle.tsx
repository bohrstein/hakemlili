import type { ReactNode } from 'react';
import { cn } from './cn';
import type { DataColor } from './tokens';

// Written out so Tailwind sees each class name.
const SQUARE: Record<DataColor | 'ink', string> = {
  ink: 'bg-ink',
  'data-1': 'bg-data-1',
  'data-2': 'bg-data-2',
  'data-3': 'bg-data-3',
  'data-4': 'bg-data-4',
  'data-5': 'bg-data-5',
  'data-6': 'bg-data-6',
};

/** The small square before a title. In a chart's title it is the colour of the chart's series; elsewhere it is ink. */
export function DataSquare({ color = 'ink', className }: { color?: DataColor | 'ink'; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-[0.55em] shrink-0', SQUARE[color], className)} />;
}

/**
 * A section's title in the serif, after its square: the reference's "■ Intelligence". `level` is the heading's rank in
 * the page; `size` is how large it is drawn, which need not follow the rank.
 */
export function SectionTitle({
  level = 2,
  size = 'heading',
  color = 'ink',
  className,
  children,
}: {
  level?: 2 | 3 | 4;
  size?: 'heading' | 'title';
  color?: DataColor | 'ink';
  className?: string;
  children: ReactNode;
}) {
  const Heading = `h${level}` as const;
  return (
    <Heading className={cn('flex items-baseline gap-[0.45em] text-ink', size === 'title' ? 'type-title' : 'type-heading', className)}>
      <DataSquare color={color} className="translate-y-[-0.08em]" />
      <span className="min-w-0">{children}</span>
    </Heading>
  );
}
