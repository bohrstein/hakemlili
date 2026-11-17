/**
 * The list of toasts on screen, as a pure reducer. At most three show at once: a fourth pushes the oldest out, so a
 * burst of messages cannot cover the page.
 */
export type ToastTone = 'neutral' | 'good' | 'bad';

export type ToastItem = {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  /** Milliseconds on screen; 0 stays until it is dismissed. */
  duration: number;
};

export type ToastAction = { type: 'add'; toast: ToastItem } | { type: 'dismiss'; id: number };

export const MAX_TOASTS = 3;

/** A failure stays until it is dismissed: a message that says work was not saved must not vanish unread. */
export function defaultToastDuration(tone: ToastTone): number {
  return tone === 'bad' ? 0 : 5000;
}

export function toastReducer(state: readonly ToastItem[], action: ToastAction): readonly ToastItem[] {
  switch (action.type) {
    case 'add':
      return [...state.filter((toast) => toast.id !== action.toast.id), action.toast].slice(-MAX_TOASTS);
    case 'dismiss':
      return state.some((toast) => toast.id === action.id) ? state.filter((toast) => toast.id !== action.id) : state;
  }
}
