import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from './cn';

/**
 * The shell of a data table: a sheet that scrolls sideways on a narrow screen, quiet headers, hairlines between rows
 * and numbers in mono, right-aligned, so columns of figures line up. Give it a `label` when it can scroll: the frame
 * then takes focus and arrow keys move it.
 *
 * The frame is `relative` so a header that is only for screen readers (`sr-only` is absolutely positioned) stays inside
 * it; otherwise that header sits where the column would be and widens the whole page on a phone.
 */
export function Table({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn('relative overflow-x-auto rounded-(--hk-radius-panel) border border-line bg-surface', className)}
      {...(label ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})}
    >
      <table className="w-full border-collapse text-left text-[0.8125rem]">{children}</table>
    </div>
  );
}

export function THead({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...rest} className={className} />;
}

export function TBody({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...rest} className={cn('[&>tr:last-child>td]:border-b-0', className)} />;
}

export type RowTone = 'bad' | 'warn';

const ROW_TONE: Record<RowTone, string> = {
  bad: 'bg-bad/6 hover:bg-bad/10',
  warn: 'bg-warn/6 hover:bg-warn/10',
};

/**
 * `current` marks the row the keyboard is on (a full fill, so it stands out from hover and from a tint). `tone` tints a
 * row that needs attention, very faintly; use it sparingly and always with a word in the row (D-051).
 */
export function TR({ current = false, tone, className, ...rest }: HTMLAttributes<HTMLTableRowElement> & { current?: boolean; tone?: RowTone }) {
  return (
    <tr
      {...rest}
      aria-current={current || undefined}
      className={cn('transition-colors duration-100', tone ? ROW_TONE[tone] : 'hover:bg-fill/60', 'aria-[current]:bg-fill', className)}
    />
  );
}

/** The class of a link inside a table cell: ink, and the selection blue with an underline only on hover or focus (D-051). */
export const CELL_LINK = 'text-ink underline-offset-2 hover:text-nav hover:underline focus-visible:text-nav';

export function TH({ numeric = false, className, scope = 'col', ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      {...rest}
      scope={scope}
      className={cn('h-9 border-b border-(color:--hk-th-rule) bg-fill px-3 text-[0.8125rem] font-medium whitespace-nowrap text-(color:--hk-th-ink)', numeric && 'text-right', className)}
    />
  );
}

export function TD({ numeric = false, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      {...rest}
      // One line per cell: a table too wide for the screen scrolls inside its frame instead of breaking words. A column of
      // long text opts out with `whitespace-normal`.
      className={cn('border-b border-line px-3 py-2.5 align-middle whitespace-nowrap', numeric && 'text-right font-mono tabular-nums', className)}
    />
  );
}
