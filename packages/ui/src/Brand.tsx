import { PRODUCT_NAME } from '@hakemli/core';
import { cn } from './cn';
import { LOGO_LAYERS, LOGO_MARK, LOGO_SIZE } from './logo';

const [OX, OY, OW, OH] = LOGO_MARK.outline;
const S = LOGO_MARK.stroke;
// The mark's own box: from the outlined frame to the far edge of the filled ones.
const MARK_BOX = {
  x: OX,
  y: OY,
  w: Math.max(...LOGO_MARK.fills.map(([x, , w]) => x + w)) - OX,
  h: Math.max(...LOGO_MARK.fills.map(([, y, , h]) => y + h)) - OY,
};

// Each pair is written out so Tailwind sees the class names.
function MarkShapes({ fill, stroke }: { fill: 'fill-ink' | 'fill-on-brand'; stroke: 'stroke-ink' | 'stroke-on-brand' }) {
  return (
    <>
      <rect x={OX + S / 2} y={OY + S / 2} width={OW - S} height={OH - S} fill="none" strokeWidth={S} className={stroke} />
      {LOGO_MARK.fills.map(([x, y, w, h]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} className={fill} />
      ))}
    </>
  );
}

/**
 * The mark alone: three frames on a grid of two rows, one an outline and two filled, in ink. It is the logo's left end,
 * for a place too small for the name. Decoration: the name is said by whatever stands beside it.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={`${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.w} ${MARK_BOX.h}`} className={cn('inline-block h-[0.75em] w-auto shrink-0', className)}>
      <MarkShapes fill="fill-ink" stroke="stroke-ink" />
    </svg>
  );
}

/**
 * The logo (D-045): the mark and the name in a high-contrast serif, on a pill. Black on paper, a quiet grey in the room.
 * Its height follows the font size around it (`text-sm` in a desk's bar, the default in the console). It is one image
 * with the product's name as its label, so a screen reader says the name once.
 */
export function Brand({ className }: { className?: string }) {
  const { width, height } = LOGO_SIZE;
  return (
    <svg role="img" aria-label={PRODUCT_NAME} viewBox={`0 0 ${width} ${height}`} className={cn('inline-block h-[1.8em] w-auto shrink-0 align-middle text-[1.125rem]', className)}>
      <rect width={width} height={height} rx={height / 2} className="fill-brand" />
      <MarkShapes fill="fill-on-brand" stroke="stroke-on-brand" />
      {LOGO_LAYERS.map((layer, index) => (
        <path key={index} d={layer.d} className={layer.cut ? 'fill-brand' : 'fill-on-brand'} />
      ))}
    </svg>
  );
}
