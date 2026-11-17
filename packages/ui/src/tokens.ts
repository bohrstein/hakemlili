/**
 * The colour tokens as data, for places a class name cannot reach (a chart, the browser's theme colour, the icon) and
 * for tests. The stylesheet the browser uses is theme.css; `tokens.test.ts` keeps the two equal.
 * Meaning of each token and of the two themes: docs/engineering/conventions.md, "UI".
 */
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const COLORS = {
  canvas: { light: '#f2f3f4', dark: '#0b0c0d' },
  surface: { light: '#fcfcfd', dark: '#131517' },
  fill: { light: '#e8eaed', dark: '#1e2124' },
  line: { light: '#dfe2e6', dark: '#272b30' },
  'line-strong': { light: '#878d97', dark: '#626973' },
  ink: { light: '#101214', dark: '#eff1f3' },
  muted: { light: '#555b65', dark: '#9da4ae' },
  dim: { light: '#7e858f', dark: '#6b727c' },
  mark: { light: '#f2ce3c', dark: '#f2ce3c' },
  'on-mark': { light: '#101214', dark: '#101214' },
  primary: { light: '#101214', dark: '#eff1f3' },
  'on-primary': { light: '#fcfcfd', dark: '#0b0c0d' },
  good: { light: '#0a7347', dark: '#3fcf8e' },
  bad: { light: '#c62f29', dark: '#ff6f66' },
} as const;

export type ColorToken = keyof typeof COLORS;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new RangeError('Expected a colour written as #rrggbb.');
  const [r, g, b] = [match[1], match[2], match[3]].map((part) => channel(Number.parseInt(part ?? '0', 16)));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG contrast ratio between two colours, from 1 (the same) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}
