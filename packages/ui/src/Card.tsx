import type { ElementType, ReactNode } from 'react';
import { cn } from './cn';

/**
 * A sheet that holds one thing: a chart, a summary, a list of updates. A hairline and 8 px corners, no shadow: on a
 * white page the line is what tells it apart. `as` names the element (`section`, `article`, `li`) when it is one.
 */
export function Card({ as: Element = 'div', className, children }: { as?: ElementType; className?: string; children: ReactNode }) {
  return <Element className={cn('rounded-(--hk-radius-panel) border border-line bg-surface p-4', className)}>{children}</Element>;
}
