import { describe, expect, it } from 'vitest';
import { WIPE_START, WIPE_STEPS, clampWipe, stepWipe, wipeFromPointer } from '../wipe';

describe('the wipe position', () => {
  it('starts in the middle and clamps to 0 to 100', () => {
    expect(WIPE_START).toBe(50);
    expect([clampWipe(-5), clampWipe(120), clampWipe(33)]).toEqual([0, 100, 33]);
    expect([clampWipe(Number.NaN), clampWipe('7'), clampWipe(undefined)]).toEqual([50, 50, 50]);
  });

  it('steps by the arrows, bigger with Shift, and stops at the ends', () => {
    expect(stepWipe(50, 1)).toBe(50 + WIPE_STEPS.small);
    expect(stepWipe(50, -1, true)).toBe(50 - WIPE_STEPS.large);
    expect(stepWipe(1, -1)).toBe(0);
    expect(stepWipe(99, 1, true)).toBe(100);
  });

  it('follows the pointer over the box and is the middle for an empty box', () => {
    expect(wipeFromPointer(150, 100, 200)).toBe(25);
    expect(wipeFromPointer(0, 100, 200)).toBe(0);
    expect(wipeFromPointer(900, 100, 200)).toBe(100);
    expect(wipeFromPointer(10, 0, 0)).toBe(50);
  });
});
