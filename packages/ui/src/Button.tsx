import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';
import { Kbd } from './Kbd';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

const BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border font-medium select-none ' +
  'transition-[background-color,border-color,color,translate] duration-100 active:translate-y-px ' +
  'disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 ' +
  'pointer-coarse:min-h-11';

// Actions are ink. Yellow is never a button: it marks where you are and what you chose.
const VARIANT: Record<ButtonVariant, string> = {
  primary: 'border-primary bg-primary text-on-primary hover:bg-primary/85 hover:border-primary/85',
  secondary: 'border-line-strong bg-surface text-ink hover:bg-fill',
  ghost: 'border-transparent text-muted hover:bg-fill hover:text-ink',
  danger: 'border-bad/60 bg-surface text-bad hover:bg-bad/10',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[0.8125rem]',
  md: 'h-10 px-4 text-sm',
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
