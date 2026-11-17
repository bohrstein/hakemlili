import { PRODUCT_NAME } from '@hakemli/core';
import { cn } from './cn';

/**
 * The product's mark: a pair of frames, one of them chosen. It is the smallest picture of what a reviewer does.
 * Drawn from two squares so it follows the theme; the icon in each app draws the same two squares.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 gap-[3px]', className)}>
      <span className="size-[0.875em] rounded-[0.24em] border-[0.11em] border-ink" />
      <span className="size-[0.875em] rounded-[0.24em] bg-mark" />
    </span>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-[1.0625rem] text-ink', className)}>
      <BrandMark />
      <span className="font-display font-semibold tracking-tight [font-stretch:92%]">{PRODUCT_NAME}</span>
    </span>
  );
}
