'use client';

import { useId, type ReactNode } from 'react';
import { cn } from './cn';

/**
 * A choice between a few views of the same thing: a breakdown, a period, a theme. It is a group of the browser's own
 * radio buttons, so the arrow keys move the choice and a screen reader announces it as one of several.
 */
export function Segmented<Value extends string>({ label, value, onChange, options, className }: { label: string; value: Value; onChange: (value: Value) => void; options: readonly { value: Value; label: ReactNode }[]; className?: string }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex rounded-lg bg-fill p-0.5', className)}>
      {options.map((option) => (
        <label key={option.value} className="relative cursor-pointer">
          <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} className="peer sr-only" />
          <span
            className={cn(
              'inline-flex h-8 items-center rounded-md px-3 text-[0.8125rem] whitespace-nowrap text-muted transition-colors duration-100 pointer-coarse:h-10',
              // The chosen view is an ink chip: it reads in both themes and leaves the marker to navigation and answers.
              'peer-checked:bg-primary peer-checked:font-medium peer-checked:text-on-primary',
              // The radio itself is hidden, so its focus ring is drawn on the label.
              'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:shadow-[0_0_0_2px_var(--hk-mark)]',
            )}
          >
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}
