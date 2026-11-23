import { ImageResponse } from 'next/og';
import { COLORS, LOGO_MARK } from '@hakemli/ui';

export const size = { width: 32, height: 32 };
export const contentType = 'image/png';

// The mark on a 3 by 2 grid of 8 px cells, centred on the tile.
const CELL = 8;
const [OX, OY] = LOGO_MARK.outline;
const UNIT = LOGO_MARK.outline[2];
const cell = (x: number, y: number) => ({ left: 4 + Math.round(((x - OX) / UNIT) * CELL), top: 8 + Math.round(((y - OY) / UNIT) * CELL) });

/** The logo's mark as the tab icon: the three frames in white on a black tile, so it reads on a light and a dark tab bar. */
export default function Icon() {
  const ink = COLORS['on-brand'].light;
  return new ImageResponse(
    (
      <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', borderRadius: 8, background: COLORS.brand.light }}>
        <div style={{ position: 'absolute', ...cell(OX, OY), width: CELL, height: CELL, border: `1.5px solid ${ink}` }} />
        {LOGO_MARK.fills.map(([x, y]) => (
          <div key={`${x}-${y}`} style={{ position: 'absolute', ...cell(x, y), width: CELL, height: CELL, background: ink }} />
        ))}
      </div>
    ),
    size,
  );
}
