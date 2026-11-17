'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from './cn';
import { Kbd } from './Kbd';

// A key's name, not a sentence: it is the same in every language.
const ESCAPE_KEY = 'Esc';

/**
 * A modal dialog on the browser's own `<dialog>`: it traps focus, closes on Escape and gives focus back to what opened
 * it. Clicking outside closes it too. The caller owns `open` and must set it to false in `onClose`. Focus starts on the
 * first control, which is the close button: put `autoFocus` on the field a person should type into first.
 */
export function Dialog({ open, onClose, title, description, footer, closeLabel, className, children }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; footer?: ReactNode; closeLabel: string; className?: string; children?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Opening moves the focus to the first control, the close button; a dialog with a form starts in its first field.
      dialog.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        // Escape: the caller decides, so `open` stays the single source of truth.
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        // The dialog has no padding, so a click that lands on the element itself landed on the backdrop.
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'm-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-overlay',
        'transition-[opacity,translate] duration-200 ease-out open:flex starting:open:translate-y-2 starting:open:opacity-0',
        'backdrop:bg-canvas/75 backdrop:backdrop-blur-xs',
        className,
      )}
    >
      <header className="flex items-start justify-between gap-4 px-6 pt-6 pb-1">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 id={titleId} className="type-heading text-ink">
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className="max-w-[46ch] text-sm text-muted">
              {description}
            </p>
          )}
        </div>
        <button type="button" aria-label={closeLabel} aria-keyshortcuts="Escape" onClick={onClose} className="-mt-1.5 -mr-2 inline-flex shrink-0 rounded-md p-1.5 text-muted transition-colors duration-100 hover:text-ink pointer-coarse:p-3">
          <Kbd>{ESCAPE_KEY}</Kbd>
        </button>
      </header>
      {children && <div className="overflow-y-auto px-6 py-5">{children}</div>}
      {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-canvas/50 px-6 py-4">{footer}</footer>}
    </dialog>
  );
}
