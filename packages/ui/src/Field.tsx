'use client';

import { createContext, useContext, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from './cn';
import { CaretDownIcon } from './icons';

type FieldControl = { id: string; describedBy: string | undefined; invalid: boolean };

const FieldContext = createContext<FieldControl | null>(null);

/**
 * A label, one control, and what is said about it. `Input`, `Textarea` and `Select` placed inside pick up the id and
 * the description from here, so a screen reader hears the label, the hint and the error with the control.
 */
export function Field({ label, hint, error, className, children }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; className?: string; children: ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={id} className="text-[0.8125rem] leading-none font-medium text-ink">
        {label}
      </label>
      <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error) }}>{children}</FieldContext.Provider>
      {error && (
        <p id={errorId} role="alert" className="text-[0.8125rem] text-bad">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-[0.8125rem] text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

// The outline is strong enough to find the field without its label (3:1 on every surface). 16 px on a phone so iOS
// does not zoom into the field.
const CONTROL =
  'w-full rounded-lg border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-dim ' +
  'transition-[border-color,background-color] duration-100 hover:border-ink aria-invalid:border-bad ' +
  'disabled:pointer-events-none disabled:bg-fill disabled:text-muted sm:text-sm pointer-coarse:min-h-11';

function useControl(id: string | undefined, describedBy: string | undefined, invalid: boolean | 'true' | 'false' | 'grammar' | 'spelling' | undefined) {
  const field = useContext(FieldContext);
  return {
    id: id ?? field?.id,
    'aria-describedby': describedBy ?? field?.describedBy,
    'aria-invalid': invalid ?? (field?.invalid || undefined),
  };
}

export function Input({ className, id, 'aria-describedby': describedBy, 'aria-invalid': invalid, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} {...useControl(id, describedBy, invalid)} className={cn(CONTROL, 'h-10', className)} />;
}

export function Textarea({ className, id, 'aria-describedby': describedBy, 'aria-invalid': invalid, rows = 3, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} rows={rows} {...useControl(id, describedBy, invalid)} className={cn(CONTROL, 'resize-y py-2.5', className)} />;
}

/** The browser's own select: it already works with a keyboard, a screen reader and a phone. Only the closed state is styled. */
export function Select({ className, id, 'aria-describedby': describedBy, 'aria-invalid': invalid, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select {...rest} {...useControl(id, describedBy, invalid)} className={cn(CONTROL, 'h-10 appearance-none pr-9', className)}>
        {children}
      </select>
      <CaretDownIcon aria-hidden weight="bold" className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-muted" />
    </span>
  );
}

/**
 * A file picker drawn in our type, so its button speaks the page's language (the browser's own says "Choose File" in
 * the browser's). The browser's input is still there, hidden but focusable: the keyboard, a screen reader and the
 * field's label work as they would on it. `choose` and `none` are the words; `fileName` is what was picked.
 */
export function FileInput({
  choose,
  none,
  fileName,
  className,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  disabled,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { choose: ReactNode; none: ReactNode; fileName: string | null }) {
  const control = useControl(id, describedBy, invalid);
  return (
    <label
      htmlFor={control.id}
      className={cn(
        'flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg border border-line-strong bg-surface pr-3 pl-1 text-sm transition-[border-color] duration-100 hover:border-ink pointer-coarse:min-h-11',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:shadow-[0_0_0_2px_var(--hk-mark)] has-[[aria-invalid=true]]:border-bad',
        disabled && 'pointer-events-none bg-fill text-muted',
        className,
      )}
    >
      <input {...rest} {...control} type="file" disabled={disabled} className="sr-only" />
      <span className="inline-flex h-8 shrink-0 items-center rounded-md border border-line-strong bg-canvas px-3 text-[0.8125rem] font-medium text-ink">{choose}</span>
      <span className={cn('min-w-0 truncate', fileName ? 'text-ink' : 'text-muted')}>{fileName ?? none}</span>
    </label>
  );
}
