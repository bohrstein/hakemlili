/**
 * The before/after wipe's position, pure: where the divider is (0 to 100, a share of the box's width), moved by a pointer
 * or by the arrows of its handle.
 */

export const WIPE_START = 50;
/** What the arrows move the divider by: plain, and with Shift. */
export const WIPE_STEPS = { small: 2, large: 10 } as const;

/** A position within 0 to 100; anything that is not a finite number is the middle. */
export function clampWipe(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : WIPE_START;
}

/** One press of an arrow: `direction` is -1 for left and 1 for right. */
export function stepWipe(position: number, direction: number, large = false): number {
  return clampWipe(clampWipe(position) + Math.sign(direction) * (large ? WIPE_STEPS.large : WIPE_STEPS.small));
}

/** The position a pointer at window `x` means over a box starting at `left` and `width` wide; an empty box is the middle. */
export function wipeFromPointer(x: number, left: number, width: number): number {
  return width > 0 ? clampWipe(((x - left) / width) * 100) : WIPE_START;
}
