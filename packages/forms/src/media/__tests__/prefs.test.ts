import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, LENS_RANGE, PREFS_KEY, ZOOM_RANGE, clampLens, clampZoom, mergePrefs, parsePrefs, readPrefs, stepLens, stepZoom, writePrefs } from '../prefs';

describe('parsePrefs', () => {
  it('gives the defaults for nothing, an empty text or text that is not JSON', () => {
    for (const raw of [null, undefined, '', '{', 'null', '[1,2]', '"x"', '42']) expect(parsePrefs(raw)).toEqual(DEFAULT_PREFS);
  });

  it('reads good values and clamps the ones out of range', () => {
    expect(parsePrefs('{"magnifier":true,"zoom":4,"lens":300}')).toEqual({ magnifier: true, magnifierWipe: false, zoom: 4, lens: 300, beforeAfter: true });
    expect(parsePrefs('{"zoom":99,"lens":9000}')).toMatchObject({ zoom: ZOOM_RANGE.max, lens: LENS_RANGE.max });
    expect(parsePrefs('{"zoom":0.1,"lens":-5}')).toMatchObject({ zoom: ZOOM_RANGE.min, lens: LENS_RANGE.min });
  });

  it('takes each field on its own: a bad one falls back, the others stay', () => {
    expect(parsePrefs('{"magnifier":"yes","zoom":"big","lens":333.4}')).toEqual({ magnifier: true, magnifierWipe: false, zoom: DEFAULT_PREFS.zoom, lens: 333, beforeAfter: true });
    expect(parsePrefs('{"magnifier":true,"zoom":null}')).toEqual({ ...DEFAULT_PREFS, magnifier: true });
  });
});

describe('the magnifier flag', () => {
  it('is on when nothing is stored (or the value is not a boolean) and off only when switched off', () => {
    expect(DEFAULT_PREFS.magnifier).toBe(true);
    expect(parsePrefs(null).magnifier).toBe(true);
    expect(parsePrefs('{"zoom":4}').magnifier).toBe(true);
    expect(parsePrefs('{"magnifier":"no"}').magnifier).toBe(true);
    expect(parsePrefs('{"magnifier":false}').magnifier).toBe(false);
    expect(parsePrefs(mergePrefs(null, { magnifier: false })).magnifier).toBe(false);
  });
});

describe('the before/after flag', () => {
  it('is on by default and by anything but false, and survives a merge', () => {
    expect(DEFAULT_PREFS.beforeAfter).toBe(true);
    expect(parsePrefs('{"beforeAfter":false}').beforeAfter).toBe(false);
    expect(parsePrefs('{"beforeAfter":true}').beforeAfter).toBe(true);
    expect(parsePrefs('{"beforeAfter":"no"}').beforeAfter).toBe(true);
    const stored = mergePrefs('{"zoom":4,"later":1}', { beforeAfter: false });
    expect(JSON.parse(stored)).toEqual({ zoom: 4, later: 1, beforeAfter: false });
    expect(parsePrefs(stored)).toMatchObject({ zoom: 4, beforeAfter: false });
  });
});

describe('clamps and steps', () => {
  it('turn non-numbers into the default and keep a number in range', () => {
    expect([clampZoom(Number.NaN), clampZoom(Infinity), clampZoom('3'), clampLens(undefined)]).toEqual([DEFAULT_PREFS.zoom, DEFAULT_PREFS.zoom, DEFAULT_PREFS.zoom, DEFAULT_PREFS.lens]);
    expect(clampZoom(2)).toBe(2);
  });

  it('step the zoom and the size with the wheel and stop at the ends', () => {
    expect(stepZoom(3, -1)).toBeGreaterThan(3);
    expect(stepZoom(3, 1)).toBeLessThan(3);
    expect(stepZoom(ZOOM_RANGE.max, -1)).toBe(ZOOM_RANGE.max);
    expect(stepZoom(ZOOM_RANGE.min, 1)).toBe(ZOOM_RANGE.min);
    expect(stepLens(240, -1)).toBe(240 + LENS_RANGE.step);
    expect(stepLens(LENS_RANGE.min, 1)).toBe(LENS_RANGE.min);
    expect(stepLens(LENS_RANGE.max, -1)).toBe(LENS_RANGE.max);
  });
});

describe('the magnifier setting while the wipe shows', () => {
  it('is off unless it was switched on, whatever the plain magnifier says', () => {
    expect(DEFAULT_PREFS.magnifierWipe).toBe(false);
    expect(parsePrefs(null).magnifierWipe).toBe(false);
    expect(parsePrefs('{"magnifier":true}').magnifierWipe).toBe(false);
    expect(parsePrefs('{"magnifierWipe":"yes"}').magnifierWipe).toBe(false);
    expect(parsePrefs('{"magnifierWipe":1}').magnifierWipe).toBe(false);
    expect(parsePrefs('{"magnifierWipe":true}').magnifierWipe).toBe(true);
    // The two are remembered apart.
    const both = parsePrefs(mergePrefs(mergePrefs(null, { magnifier: false }), { magnifierWipe: true }));
    expect(both.magnifier).toBe(false);
    expect(both.magnifierWipe).toBe(true);
  });

  it('keeps keys it does not know when written', () => {
    expect(JSON.parse(mergePrefs('{"later":7}', { magnifierWipe: true }))).toEqual({ later: 7, magnifierWipe: true });
  });
});

describe('mergePrefs', () => {
  it('writes the changed fields clamped and keeps keys it does not know', () => {
    const out = JSON.parse(mergePrefs('{"magnifier":true,"beforeAfter":false}', { zoom: 50 })) as Record<string, unknown>;
    expect(out).toEqual({ magnifier: true, beforeAfter: false, zoom: ZOOM_RANGE.max });
  });

  it('starts afresh over damaged text', () => {
    expect(JSON.parse(mergePrefs('{oops', { magnifier: true }))).toEqual({ magnifier: true });
  });
});

describe('the browser storage', () => {
  afterEach(() => vi.unstubAllGlobals());

  const withStorage = (storage: Partial<Storage>) => vi.stubGlobal('window', { localStorage: storage });

  it('is read and written under one key', () => {
    const data = new Map<string, string>();
    withStorage({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) });
    writePrefs({ magnifier: true, lens: 400 });
    expect([...data.keys()]).toEqual([PREFS_KEY]);
    expect(readPrefs()).toEqual({ magnifier: true, magnifierWipe: false, zoom: DEFAULT_PREFS.zoom, lens: 400, beforeAfter: true });
  });

  it('gives the defaults, and throws nothing, when storage throws', () => {
    const boom = () => {
      throw new Error('blocked');
    };
    withStorage({ getItem: boom, setItem: boom });
    expect(readPrefs()).toEqual(DEFAULT_PREFS);
    expect(() => writePrefs({ magnifier: true })).not.toThrow();
  });

  it('gives the defaults when even reaching storage throws, or there is no window', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('denied');
      },
    });
    expect(readPrefs()).toEqual(DEFAULT_PREFS);
    expect(() => writePrefs({ zoom: 2 })).not.toThrow();
    vi.unstubAllGlobals();
    expect(readPrefs()).toEqual(DEFAULT_PREFS);
  });
});
