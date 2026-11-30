import { describe, expect, it } from 'vitest';
import { dropAt, type Box } from '../reorder';

const row = (n: number, top = 0): Box[] => Array.from({ length: n }, (_, i) => ({ left: i * 100, right: i * 100 + 90, top, bottom: top + 40 }));

describe('dropAt', () => {
  const boxes = row(3);

  it('counts the targets whose middle the pointer has passed', () => {
    expect(dropAt(boxes, -20, 20).to).toBe(0);
    expect(dropAt(boxes, 40, 20).to).toBe(0);
    expect(dropAt(boxes, 60, 20).to).toBe(1);
    expect(dropAt(boxes, 160, 20).to).toBe(2);
    expect(dropAt(boxes, 900, 20).to).toBe(3);
  });

  it('puts the indicator at the edge it would land on', () => {
    expect(dropAt(boxes, -20, 20).edge).toEqual({ x: 0, top: 0, bottom: 40 });
    expect(dropAt(boxes, 160, 20).edge).toEqual({ x: 195, top: 0, bottom: 40 });
    expect(dropAt(boxes, 900, 20).edge).toEqual({ x: 290, top: 0, bottom: 40 });
  });

  it('has nowhere to land when it is alone', () => {
    expect(dropAt([], 10, 10)).toEqual({ to: 0, edge: null });
  });

  it('reads wrapped rows in order: a row above is before, a row below is after', () => {
    const wrapped = [...row(2, 0), ...row(2, 60)];
    expect(dropAt(wrapped, 10, 80).to).toBe(2);
    expect(dropAt(wrapped, 500, 80).to).toBe(4);
    expect(dropAt(wrapped, 10, 20).to).toBe(0);
    expect(dropAt(wrapped, 500, 20).to).toBe(2);
    expect(dropAt(wrapped, 500, 20).edge).toEqual({ x: 190, top: 0, bottom: 40 });
  });
});
