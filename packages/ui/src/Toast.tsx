'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';
import { CheckCircleIcon, WarningCircleIcon, XIcon, type Icon } from './icons';
import { defaultToastDuration, toastReducer, type ToastItem, type ToastTone } from './toastState';

export type ToastInput = { title: string; description?: string; tone?: ToastTone; duration?: number };

type ToastApi = { show: (toast: ToastInput) => number; dismiss: (id: number) => void };

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast needs a <ToastProvider> above it.');
  return api;
}

/**
 * Short messages about something that just happened. `label` names the region for screen readers and `dismissLabel`
 * names each close button; both come from the app's message catalog.
 */
export function ToastProvider({ label, dismissLabel, children }: { label: string; dismissLabel: string; children: ReactNode }) {
  const [toasts, dispatch] = useReducer(toastReducer, []);
  const nextId = useRef(1);

  const show = useCallback(({ title, description, tone = 'neutral', duration }: ToastInput) => {
    const id = nextId.current;
    nextId.current += 1;
    dispatch({ type: 'add', toast: { id, title, description, tone, duration: duration ?? defaultToastDuration(tone) } });
    return id;
  }, []);
  const dismiss = useCallback((id: number) => dispatch({ type: 'dismiss', id }), []);
  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastRegion toasts={toasts} label={label} dismissLabel={dismissLabel} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

function ToastRegion({ toasts, label, dismissLabel, onDismiss }: { toasts: readonly ToastItem[]; label: string; dismissLabel: string; onDismiss: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const count = toasts.length;
  const newest = toasts[count - 1]?.id;

  // The region is a popover so that it is drawn in the top layer, where an open dialog also lives. That layer is
  // ordered by arrival: when a dialog is open, showing the region again puts the toast above it. A modal dialog makes
  // everything outside it inert, so such a toast can be read but not clicked until the dialog closes.
  useEffect(() => {
    const region = ref.current;
    if (!region || typeof region.showPopover !== 'function') return;
    const shown = region.matches(':popover-open');
    if (count === 0) {
      if (shown) region.hidePopover();
      return;
    }
    if (shown && !document.querySelector('dialog:modal')) return;
    if (shown) region.hidePopover();
    region.showPopover();
  }, [count, newest]);

  return (
    <div
      ref={ref}
      popover="manual"
      role="region"
      aria-label={label}
      className="fixed inset-auto right-4 bottom-4 z-50 m-0 w-[min(23rem,calc(100vw-2rem))] overflow-visible border-0 bg-transparent p-0 text-ink"
    >
      <div className="flex flex-col gap-2">
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} dismissLabel={dismissLabel} onDismiss={onDismiss} />
        ))}
      </div>
    </div>
  );
}

// A failure and a success are named by an icon as well as by colour; a plain notice needs neither.
const TONE: Record<ToastTone, { icon: Icon | null; colour: string }> = {
  neutral: { icon: null, colour: '' },
  good: { icon: CheckCircleIcon, colour: 'text-good' },
  bad: { icon: WarningCircleIcon, colour: 'text-bad' },
};

function ToastCard({ toast, dismissLabel, onDismiss }: { toast: ToastItem; dismissLabel: string; onDismiss: (id: number) => void }) {
  // Reading or reaching for a toast keeps it on screen.
  const [held, setHeld] = useState(false);
  const { icon: ToneIcon, colour } = TONE[toast.tone];

  useEffect(() => {
    if (toast.duration <= 0 || held) return;
    const timer = window.setTimeout(() => onDismiss(toast.id), toast.duration);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.duration, held, onDismiss]);

  return (
    <div
      role={toast.tone === 'bad' ? 'alert' : 'status'}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="flex items-start gap-3 rounded-xl border border-line bg-surface py-3.5 pr-2.5 pl-4 shadow-overlay transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0"
    >
      {ToneIcon && <ToneIcon aria-hidden weight="fill" className={cn('mt-px size-[1.125rem] shrink-0', colour)} />}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-medium text-ink">{toast.title}</p>
        {toast.description && <p className="text-[0.8125rem] text-muted">{toast.description}</p>}
      </div>
      <button type="button" aria-label={dismissLabel} onClick={() => onDismiss(toast.id)} className="-my-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-100 hover:bg-fill hover:text-ink pointer-coarse:size-11">
        <XIcon aria-hidden weight="bold" className="size-3.5" />
      </button>
    </div>
  );
}
