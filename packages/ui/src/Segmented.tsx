'use client';

import { useId, type ReactNode } from 'react';
import { cn } from './cn';

/**
 * A choice between a few views of the same thing: a breakdown, a period, a theme. It is a group of the browser's own
 * radio buttons, so the arrow keys move the choice and a screen reader announces it as one of several.
 */
export function Segmented<Value extends string>({
  label,
  value,
  onChange,
  options,
  stretch = false,
  className,
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: readonly { value: Value; label: ReactNode }[];
  /** The options share the whole width, each the same: for a narrow place like a menu. */
  stretch?: boolean;
  className?: string;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn('rounded-full bg-line/60 p-1', stretch ? 'flex w-full' : 'inline-flex', className)}>
      {options.map((option) => (
        <label key={option.value} className={cn('relative cursor-pointer', stretch && 'flex-1')}>
          <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} className="peer sr-only" />
          <span
            className={cn(
              'inline-flex h-8 items-center rounded-full px-4 text-[0.8125rem] whitespace-nowrap text-muted transition-colors duration-100 hover:text-ink pointer-coarse:h-10',
              stretch && 'w-full justify-center',
              // The chosen view is a black pill on a grey track: the strongest thing in the control, without colour.
              'peer-checked:bg-primary peer-checked:text-on-primary',
              // The radio itself is hidden, so its focus ring is drawn on the label.
              'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2',
            )}
          >
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}
