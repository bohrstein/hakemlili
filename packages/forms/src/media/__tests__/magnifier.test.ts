import { describe, expect, it } from 'vitest';
import { fitRect, lensGeometry, placeLens } from '../magnifier';

describe('fitRect', () => {
  it('centres a wide picture in a tall box with bars above and below', () => {
    expect(fitRect({ width: 400, height: 400 }, { width: 800, height: 400 })).toEqual({ left: 0, top: 100, width: 400, height: 200 });
  });
  it('centres a tall picture in a wide box with bars at the sides', () => {
    expect(fitRect({ width: 400, height: 200 }, { width: 100, height: 200 })).toEqual({ left: 150, top: 0, width: 100, height: 200 });
  });
  it('is empty while the size is unknown', () => {
    expect(fitRect({ width: 0, height: 10 }, { width: 5, height: 5 }).width).toBe(0);
    expect(fitRect({ width: 10, height: 10 }, { width: 0, height: 0 }).height).toBe(0);
  });
});

describe('lensGeometry', () => {
  it('covers lens / zoom pixels of the picture and offsets the enlarged picture to the centre', () => {
    const g = lensGeometry({ width: 1000, height: 500, lens: 240, zoom: 4, u: 0.5, v: 0.5 });
    expect([g.width, g.height]).toEqual([240, 240]);
    expect(g.fw).toBeCloseTo(60 / 1000);
    expect(g.fh).toBeCloseTo(60 / 500);
    expect([g.imageWidth, g.imageHeight]).toEqual([4000, 2000]);
    // The centre of the picture sits at the centre of the lens.
    expect(g.left + 0.5 * g.imageWidth).toBeCloseTo(120);
    expect(g.top + 0.5 * g.imageHeight).toBeCloseTo(120);
  });
  it('keeps the region inside the picture at the edges', () => {
    const g = lensGeometry({ width: 1000, height: 1000, lens: 200, zoom: 2, u: 0, v: 1 });
    expect(g.cu).toBeCloseTo(g.fw / 2);
    expect(g.cv).toBeCloseTo(1 - g.fh / 2);
    expect(g.left).toBeCloseTo(0);
    expect(g.top).toBeCloseTo(200 - g.imageHeight);
  });
  it('shrinks the panel for a small picture instead of stretching it', () => {
    const g = lensGeometry({ width: 40, height: 400, lens: 240, zoom: 2, u: 0.5, v: 0.5 });
    expect(g.width).toBe(80);
    expect(g.fw).toBe(1);
    expect(g.height).toBe(240);
  });
});

describe('placeLens', () => {
  const base = { width: 300, height: 260, vw: 1200, vh: 800 };
  it('sits right of and below the pointer', () => {
    expect(placeLens({ ...base, x: 100, y: 100 })).toEqual({ left: 120, top: 120, flipped: false });
  });
  it('flips to the left and above near the right and bottom edges', () => {
    const at = placeLens({ ...base, x: 1150, y: 700 });
    expect(at.flipped).toBe(true);
    expect(at.left).toBe(1150 - 20 - 300);
    expect(at.top).toBe(700 - 20 - 260);
  });
  it('never leaves the window', () => {
    for (const [x, y] of [[0, 0], [1200, 800], [5, 790], [1195, 3]] as const) {
      const at = placeLens({ ...base, x, y });
      expect(at.left).toBeGreaterThanOrEqual(8);
      expect(at.top).toBeGreaterThanOrEqual(8);
      expect(at.left + base.width).toBeLessThanOrEqual(base.vw - 8);
      expect(at.top + base.height).toBeLessThanOrEqual(base.vh - 8);
    }
  });
});
