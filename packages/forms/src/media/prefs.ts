/**
 * The desk's display settings, kept in this browser (`localStorage`, D-048) and nowhere else: whether the magnifier is on,
 * its zoom, its lens size and whether an edit is shown as a before/after wipe. One namespaced key holds one small object. Storage can be missing, blocked or full, and what
 * is in it can be hand-edited or from an older version, so every access is guarded and a bad value falls back to its
 * default. Keys this module does not know are written back untouched.
 */

export type DisplayPrefs = {
  magnifier: boolean;
  /** The same switch while the before/after wipe is showing: off by default, remembered apart from `magnifier`. */
  magnifierWipe: boolean;
  /** How many times the lens enlarges what is under it. */
  zoom: number;
  /** The lens's side, in CSS pixels. */
  lens: number;
  /** Whether an edit's items are shown as a wipe against the reference (on by default; only when there is one). */
  beforeAfter: boolean;
};

export const PREFS_KEY = 'hakemli.desk.display';
export const ZOOM_RANGE = { min: 1.5, max: 8, step: 1.15 } as const;
export const LENS_RANGE = { min: 160, max: 480, step: 32 } as const;
export const DEFAULT_PREFS: DisplayPrefs = { magnifier: true, magnifierWipe: false, zoom: 3, lens: 240, beforeAfter: true };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A zoom within its range; anything that is not a finite number becomes the default. */
export function clampZoom(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, ZOOM_RANGE.min, ZOOM_RANGE.max) : DEFAULT_PREFS.zoom;
}

/** A lens size within its range, in whole pixels; anything that is not a finite number becomes the default. */
export function clampLens(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, LENS_RANGE.min, LENS_RANGE.max)) : DEFAULT_PREFS.lens;
}

/** The stored object, if the text is one (a JSON object); anything else is nothing. */
function objectOf(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The settings from stored text: each field on its own, defaults for what is missing or malformed. Never throws. */
export function parsePrefs(raw: string | null | undefined): DisplayPrefs {
  const stored = objectOf(raw);
  return {
    magnifier: typeof stored.magnifier === 'boolean' ? stored.magnifier : DEFAULT_PREFS.magnifier,
    magnifierWipe: typeof stored.magnifierWipe === 'boolean' ? stored.magnifierWipe : DEFAULT_PREFS.magnifierWipe,
    zoom: clampZoom(stored.zoom ?? DEFAULT_PREFS.zoom),
    lens: clampLens(stored.lens ?? DEFAULT_PREFS.lens),
    // On unless it was switched off.
    beforeAfter: stored.beforeAfter !== false,
  };
}

/** The text to store: the old object with the changed settings clamped on top, so a key of a later version survives. */
export function mergePrefs(raw: string | null | undefined, patch: Partial<DisplayPrefs>): string {
  const next: Record<string, unknown> = { ...objectOf(raw) };
  if (patch.magnifier !== undefined) next.magnifier = patch.magnifier === true;
  if (patch.magnifierWipe !== undefined) next.magnifierWipe = patch.magnifierWipe === true;
  if (patch.zoom !== undefined) next.zoom = clampZoom(patch.zoom);
  if (patch.lens !== undefined) next.lens = clampLens(patch.lens);
  if (patch.beforeAfter !== undefined) next.beforeAfter = patch.beforeAfter !== false;
  return JSON.stringify(next);
}

/** One wheel notch: `direction` is -1 for the wheel turned up (bigger) and 1 for down. */
export function stepZoom(zoom: number, direction: number): number {
  return clampZoom(direction < 0 ? zoom * ZOOM_RANGE.step : zoom / ZOOM_RANGE.step);
}

/** The same for the lens's size. */
export function stepLens(lens: number, direction: number): number {
  return clampLens(lens + (direction < 0 ? LENS_RANGE.step : -LENS_RANGE.step));
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The remembered settings, or the defaults when there are none or the browser will not say. */
export function readPrefs(): DisplayPrefs {
  try {
    return parsePrefs(storage()?.getItem(PREFS_KEY));
  } catch {
    return DEFAULT_PREFS;
  }
}

/** Remembers the changed settings; a blocked or full storage is not an error, the settings just last this visit. */
export function writePrefs(patch: Partial<DisplayPrefs>): void {
  try {
    const area = storage();
    if (area) area.setItem(PREFS_KEY, mergePrefs(area.getItem(PREFS_KEY), patch));
  } catch {
    // Nothing to do: the desk works without memory.
  }
}
