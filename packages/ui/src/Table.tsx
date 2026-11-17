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
      className={cn('relative overflow-x-auto rounded-xl border border-line bg-surface', className)}
      {...(label ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})}
    >
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  );
}

export function THead({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...rest} className={className} />;
}

export function TBody({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...rest} className={cn('[&>tr:last-child>td]:border-b-0', className)} />;
}

/** `current` marks the row the keyboard is on. */
export function TR({ current = false, className, ...rest }: HTMLAttributes<HTMLTableRowElement> & { current?: boolean }) {
  return <tr {...rest} aria-current={current || undefined} className={cn('transition-colors duration-100 hover:bg-fill/50 aria-[current]:bg-fill', className)} />;
}

export function TH({ numeric = false, className, scope = 'col', ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      {...rest}
      scope={scope}
      className={cn('border-b border-line px-4 py-3 text-[0.8125rem] font-normal whitespace-nowrap text-muted', numeric && 'text-right', className)}
    />
  );
}

export function TD({ numeric = false, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      {...rest}
      // One line per cell: a table too wide for the screen scrolls inside its frame instead of breaking words. A column of
      // long text opts out with `whitespace-normal`.
      className={cn('border-b border-line px-4 py-3.5 align-middle whitespace-nowrap', numeric && 'text-right font-mono text-[0.8125rem] tabular-nums', className)}
    />
  );
}
