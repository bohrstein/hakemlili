import { ImageResponse } from 'next/og';
import { COLORS } from '@hakemli/ui';

export const size = { width: 32, height: 32 };
export const contentType = 'image/png';

/** The mark as the tab icon: a pair of frames, one chosen, on an ink tile so it reads on a light and a dark tab bar. */
export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: 7, background: COLORS.ink.light }}>
        <div style={{ width: 11, height: 11, borderRadius: 3, border: `2px solid ${COLORS.surface.light}` }} />
        <div style={{ width: 11, height: 11, borderRadius: 3, background: COLORS.mark.light }} />
      </div>
    ),
    size,
  );
}
