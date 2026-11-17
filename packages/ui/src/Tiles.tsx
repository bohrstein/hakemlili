'use client';

import { useId, type ReactNode } from 'react';
import { cn } from './cn';

export type TileOption<Value extends string> = {
  value: Value;
  label: ReactNode;
  /** A line under the label: what the choice means. */
  hint?: ReactNode;
  /** A word in the corner, such as "suggested". */
  note?: ReactNode;
  disabled?: boolean;
};

/**
 * One choice among several things that each need a line of explanation: a form to start from, an audience. The chosen
 * tile is filled with the marker ("what you chose", docs/design/direction.md). It is a group of the browser's own radio
 * buttons, so the arrow keys move the choice and a screen reader announces it as one of several. `value` may be null:
 * nothing chosen yet.
 */
export function Tiles<Value extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: Value | null;
  onChange: (value: Value) => void;
  options: readonly TileOption<Value>[];
  className?: string;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3', className)}>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <label key={option.value} className={cn('relative block', option.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer')}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={chosen}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                'flex h-full min-h-14 flex-col justify-center gap-0.5 rounded-lg border px-3 py-2.5 text-left transition-colors duration-100',
                chosen ? 'border-ink bg-mark text-on-mark' : 'border-line-strong bg-surface text-ink hover:bg-fill',
                // The radio itself is hidden, so its focus ring is drawn on the tile.
                'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:shadow-[0_0_0_2px_var(--hk-mark)]',
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="text-sm font-medium">{option.label}</span>
                {option.note && <span className={cn('shrink-0 font-mono text-[0.6875rem] tracking-wide uppercase', chosen ? 'text-on-mark' : 'text-muted')}>{option.note}</span>}
              </span>
              {option.hint && <span className={cn('text-[0.8125rem]', chosen ? 'text-on-mark' : 'text-muted')}>{option.hint}</span>}
            </span>
          </label>
        );
      })}
    </div>
  );
}
