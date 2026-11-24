/**
 * The colour tokens as data, for places a class name cannot reach (a chart, the browser's theme colour, the icon) and
 * for tests. The stylesheet the browser uses is theme.css; `tokens.test.ts` keeps the two equal.
 * Meaning of each token and of the two themes: docs/engineering/conventions.md, "UI".
 */
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const COLORS = {
  canvas: { light: '#ffffff', dark: '#111111' },
  surface: { light: '#ffffff', dark: '#181818' },
  fill: { light: '#f1f2f4', dark: '#232323' },
  line: { light: '#d9d9d9', dark: '#2e2e2e' },
  'line-strong': { light: '#949494', dark: '#737373' },
  ink: { light: '#000000', dark: '#f5f5f5' },
  muted: { light: '#6b6b6b', dark: '#a3a3a3' },
  dim: { light: '#949494', dark: '#6e6e6e' },
  mark: { light: '#8842fd', dark: '#b48cff' },
  'on-mark': { light: '#ffffff', dark: '#111111' },
  primary: { light: '#000000', dark: '#f5f5f5' },
  'on-primary': { light: '#ffffff', dark: '#111111' },
  brand: { light: '#000000', dark: '#2e2e2e' },
  'on-brand': { light: '#ffffff', dark: '#f5f5f5' },
  accent: { light: '#741a66', dark: '#e676fd' },
  good: { light: '#127436', dark: '#5cc98a' },
  bad: { light: '#c81e1e', dark: '#ff8a80' },
  'data-1': { light: '#8842fd', dark: '#8842fd' },
  'data-2': { light: '#fde002', dark: '#fde002' },
  'data-3': { light: '#ff7734', dark: '#ff7734' },
  'data-4': { light: '#b1fdeb', dark: '#b1fdeb' },
  'data-5': { light: '#e676fd', dark: '#e676fd' },
  'data-6': { light: '#ceff73', dark: '#ceff73' },
  'on-data': { light: '#000000', dark: '#000000' },
} as const;

/** The six data colours in order: a chart's series, and the square before a section's title. */
export const DATA_COLORS = ['data-1', 'data-2', 'data-3', 'data-4', 'data-5', 'data-6'] as const;
export type DataColor = (typeof DATA_COLORS)[number];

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
