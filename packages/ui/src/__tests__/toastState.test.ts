import { describe, expect, it } from 'vitest';
import { MAX_TOASTS, defaultToastDuration, toastReducer, type ToastItem } from '../toastState';

const toast = (id: number, tone: ToastItem['tone'] = 'neutral'): ToastItem => ({ id, title: `t${id}`, tone, duration: defaultToastDuration(tone) });
const ids = (state: readonly ToastItem[]) => state.map((item) => item.id);

describe('toastReducer', () => {
  it('adds a toast after the ones already showing', () => {
    const state = toastReducer([toast(1)], { type: 'add', toast: toast(2) });
    expect(ids(state)).toEqual([1, 2]);
  });

  it('shows three at most: a fourth pushes the oldest out', () => {
    let state: readonly ToastItem[] = [];
    for (let id = 1; id <= MAX_TOASTS + 2; id += 1) state = toastReducer(state, { type: 'add', toast: toast(id) });
    expect(ids(state)).toEqual([3, 4, 5]);
  });

  it('replaces a toast shown again under the same id instead of doubling it', () => {
    const state = toastReducer([toast(1), toast(2)], { type: 'add', toast: { ...toast(1), title: 'again' } });
    expect(ids(state)).toEqual([2, 1]);
    expect(state[1]?.title).toBe('again');
  });

  it('dismisses one and keeps the rest in order', () => {
    expect(ids(toastReducer([toast(1), toast(2), toast(3)], { type: 'dismiss', id: 2 }))).toEqual([1, 3]);
  });

  it('returns the same list when the toast is already gone, so nothing re-renders', () => {
    const state = [toast(1)];
    expect(toastReducer(state, { type: 'dismiss', id: 9 })).toBe(state);
  });
});

describe('defaultToastDuration', () => {
  it('lets a failure stay until it is dismissed and takes the others away', () => {
    expect(defaultToastDuration('bad')).toBe(0);
    expect(defaultToastDuration('good')).toBeGreaterThan(0);
    expect(defaultToastDuration('neutral')).toBeGreaterThan(0);
  });
});
