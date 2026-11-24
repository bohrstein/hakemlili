import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';
import { Kbd } from './Kbd';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'soft' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

const BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border font-medium select-none ' +
  'transition-[background-color,border-color,color,translate] duration-100 active:translate-y-px ' +
  'disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 ' +
  'pointer-coarse:min-h-11';

// The committed action is ink: black on paper, white in the room. `accent` is the marker's violet, for the one action a
// page promotes (a report to open, a study to start); `secondary` is a white button with a hairline, `soft` a grey one
// for filters and tools. Green and red stay outcomes: `danger` is a word in red, not a red block.
const VARIANT: Record<ButtonVariant, string> = {
  primary: 'border-primary bg-primary text-on-primary hover:bg-primary/85 hover:border-primary/85',
  accent: 'border-mark bg-mark text-on-mark hover:bg-mark/90 hover:border-mark/90',
  secondary: 'border-line bg-surface text-ink hover:bg-fill',
  soft: 'border-line/60 bg-fill text-ink hover:bg-line/60',
  ghost: 'border-transparent text-muted hover:bg-fill hover:text-ink',
  danger: 'border-line bg-surface text-bad hover:border-bad/40 hover:bg-bad/5',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[0.8125rem]',
  md: 'h-9 px-3.5 text-sm',
};

/** The classes of a button, for a link that must look like one: `<Link className={buttonClass({ variant: 'primary' })}>`. */
export function buttonClass({ variant = 'secondary', size = 'md' }: { variant?: ButtonVariant; size?: ButtonSize } = {}, className?: string): string {
  return cn(BASE, VARIANT[variant], SIZE[size], className);
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** The key that triggers this action, shown as a key cap. The caller binds the key; the button only shows it. */
  kbd?: string;
  /** The action is running: the button is disabled and announces itself as busy. */
  loading?: boolean;
  children: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', kbd, loading = false, disabled, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-keyshortcuts={kbd}
      className={buttonClass({ variant, size }, className)}
    >
      {loading && <span aria-hidden className="size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" />}
      {children}
      {kbd && (
        <span aria-hidden className="-mr-1.5 inline-flex">
          <Kbd>{kbd}</Kbd>
        </span>
      )}
    </button>
  );
}
