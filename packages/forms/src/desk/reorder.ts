/**
 * Where a dragged ranking target lands among the others (P2-16): pure geometry, so it is tested without a browser. The
 * boxes are the other named targets in their order on screen (the dragged one left out); the targets wrap on a narrow
 * screen, so a box above the pointer's row is before it, one below is after, and on its own row the pointer is compared
 * with each box's middle.
 */
export type Box = { left: number; right: number; top: number; bottom: number };

/** Where the drop indicator stands: a vertical line at `x` between `top` and `bottom`. */
export type DropEdge = { x: number; top: number; bottom: number };

export function dropAt(boxes: Box[], x: number, y: number): { to: number; edge: DropEdge | null } {
  const before = (box: Box) => (box.bottom < y ? true : box.top > y ? false : (box.left + box.right) / 2 < x);
  const to = boxes.filter(before).length;
  const next = boxes[to];
  const prev = boxes[to - 1];
  if (!next && !prev) return { to, edge: null };
  if (!prev && next) return { to, edge: { x: next.left, top: next.top, bottom: next.bottom } };
  if (prev && next && next.top < prev.bottom) return { to, edge: { x: (prev.right + next.left) / 2, top: Math.min(prev.top, next.top), bottom: Math.max(prev.bottom, next.bottom) } };
  const last = prev as Box;
  return { to, edge: { x: last.right, top: last.top, bottom: last.bottom } };
}

/** How far the pointer must travel sideways before a press on a target is a drag and not a click, in pixels. */
export const DRAG_SLOP = 6;
