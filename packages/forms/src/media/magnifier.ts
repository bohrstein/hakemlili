/**
 * The magnifier's geometry, pure: where an image really is inside its box, which part of it the lens samples, and where
 * the lens sits so it stays on screen. The stage draws what these say.
 */

export type Box = { width: number; height: number };
export type Rect = Box & { left: number; top: number };

/** Where an image of the natural size lies in a box when it is fitted whole (`object-fit: contain`): centred, never cut. */
export function fitRect(box: Box, natural: Box): Rect {
  if (box.width <= 0 || box.height <= 0 || natural.width <= 0 || natural.height <= 0) return { left: 0, top: 0, width: 0, height: 0 };
  const scale = Math.min(box.width / natural.width, box.height / natural.height);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

/** What the pointer is over: the hovered image's point (`u`, `v`, each 0 to 1 of the picture itself) and the window point. */
export type Probe = {
  /** Which image on the stage (a place, or the reference). */
  id: string;
  /** Its name by place (A, B, 3, the reference's word): never a variant. */
  label: string;
  /** The picture's source, which the lens samples again. */
  src: string;
  u: number;
  v: number;
  /** The picture's size on screen, in pixels. */
  width: number;
  height: number;
  /** The pointer in window coordinates. */
  x: number;
  y: number;
};

export type Lens = {
  /** The lens panel's size. A small picture on screen gives a smaller panel, never a stretched view. */
  width: number;
  height: number;
  /** The sampled region as shares of the picture (width, height) and its centre, kept inside the picture. */
  fw: number;
  fh: number;
  cu: number;
  cv: number;
  /** The whole picture's size inside the lens (`zoom` times its size on screen), and its offset there. */
  imageWidth: number;
  imageHeight: number;
  left: number;
  top: number;
};

/**
 * The region of a picture (`width` by `height` on screen) that a lens of side `lens` shows at `zoom`: the lens covers
 * `lens / zoom` pixels of the screen picture on each side, less where the picture is smaller. The centre is kept
 * inside, so the region never leaves the picture.
 */
export function lensGeometry({ width, height, lens, zoom, u, v }: { width: number; height: number; lens: number; zoom: number; u: number; v: number }): Lens {
  const panelWidth = Math.min(lens, width * zoom);
  const panelHeight = Math.min(lens, height * zoom);
  const fw = width > 0 ? Math.min(1, panelWidth / zoom / width) : 1;
  const fh = height > 0 ? Math.min(1, panelHeight / zoom / height) : 1;
  const cu = Math.min(1 - fw / 2, Math.max(fw / 2, u));
  const cv = Math.min(1 - fh / 2, Math.max(fh / 2, v));
  const imageWidth = width * zoom;
  const imageHeight = height * zoom;
  return { width: panelWidth, height: panelHeight, fw, fh, cu, cv, imageWidth, imageHeight, left: -(cu - fw / 2) * imageWidth, top: -(cv - fh / 2) * imageHeight };
}

/**
 * Where a block of `width` by `height` goes beside the pointer at (`x`, `y`) in a window of `vw` by `vh`: to the right
 * and below, flipped to the left or above when it would run out, and finally held `margin` from every edge.
 */
export function placeLens({ x, y, width, height, vw, vh, gap = 20, margin = 8 }: { x: number; y: number; width: number; height: number; vw: number; vh: number; gap?: number; margin?: number }): { left: number; top: number; flipped: boolean } {
  const flipped = x + gap + width + margin > vw;
  const left = flipped ? x - gap - width : x + gap;
  const top = y + gap + height + margin > vh ? y - gap - height : y + gap;
  const hold = (value: number, size: number, room: number) => Math.max(margin, Math.min(value, room - size - margin));
  return { left: hold(left, width, vw), top: hold(top, height, vh), flipped };
}
