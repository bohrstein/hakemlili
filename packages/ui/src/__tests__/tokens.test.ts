import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLORS, DATA_COLORS, THEMES, contrastRatio, relativeLuminance, type ColorToken } from '../tokens';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

const css = readFileSync(join(SRC, 'theme.css'), 'utf8');

describe('tokens', () => {
  it('has the same colours in the stylesheet and in tokens.ts, in both themes', () => {
    // Each token is written once: the paper value, then the room value.
    const declared = Object.fromEntries(
      [...css.matchAll(/--hk-([a-z0-9-]+): color-mix\(in srgb, (#[0-9a-f]{6}), (#[0-9a-f]{6}) var\(--hk-dark\)\);/g)].map((m) => [m[1], { light: m[2], dark: m[3] }]),
    );
    expect(declared).toEqual(COLORS);
  });

  it('hands every token to Tailwind under its own name', () => {
    for (const name of Object.keys(COLORS)) expect(css).toContain(`--color-${name}: var(--hk-${name});`);
  });

  it('removes the default palette and shadows, so only ours exist as classes', () => {
    expect(css).toMatch(/--color-\*:\s*initial;/);
    expect(css).toMatch(/--shadow-\*:\s*initial;/);
  });

  it('switches theme with one variable: by the system, or by data-theme on any element', () => {
    const rule = (selector: string) => new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]*--hk-dark:\\s*(\\d+%)`).exec(css)?.[1];
    expect(rule(':root')).toBe('0%');
    expect(rule(":root:not([data-theme='light'])")).toBe('100%');
    expect(rule("[data-theme='light']")).toBe('0%');
    expect(rule("[data-theme='dark']")).toBe('100%');
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme='light'\]\)/);
  });

  it('works the tokens out again on every themed element, so the desk can be the room inside a paper page', () => {
    expect(css).toMatch(/:root,\s*\[data-theme\]\s*\{\s*--hk-canvas:/);
  });
});

/** How far a colour is from grey, 0 to 1 (the saturation of HSV). */
function saturation(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  const max = Math.max(r ?? 0, g ?? 0, b ?? 0);
  return max === 0 ? 0 : (max - Math.min(r ?? 0, g ?? 0, b ?? 0)) / max;
}

/** The hue of a colour in degrees (HSV). */
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const spread = max - Math.min(r, g, b);
  const sixth = max === r ? ((g - b) / spread) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return (sixth * 60 + 360) % 360;
}

/** The analysis theme (D-045): a black-and-white interface, so that colour belongs to the data. */
describe.each(THEMES)('the analysis theme in the %s theme', (theme) => {
  it('keeps the interface grey: no neutral carries a colour of its own', () => {
    for (const name of ['canvas', 'surface', 'fill', 'line', 'line-strong', 'ink', 'muted', 'dim', 'primary', 'on-primary', 'brand', 'on-brand'] as const) {
      expect(saturation(COLORS[name][theme]), name).toBeLessThanOrEqual(0.06);
    }
  });

  it('carries black text on every light data colour (2 to 6), and the violet one takes the marker\'s text', () => {
    for (const name of DATA_COLORS.slice(1)) expect(contrastRatio(COLORS['on-data'][theme], COLORS[name][theme]), name).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(COLORS['on-mark'].light, COLORS['data-1'][theme])).toBeGreaterThanOrEqual(4.5);
  });

  it('has six data colours, each its own hue, the same in both themes', () => {
    const hues = DATA_COLORS.map((name) => Math.round(hue(COLORS[name][theme])));
    expect(new Set(hues).size).toBe(DATA_COLORS.length);
    for (const name of DATA_COLORS) expect(COLORS[name].light).toBe(COLORS[name].dark);
  });
});

describe('contrastRatio', () => {
  it('follows the WCAG definition', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });

  it('refuses anything that is not #rrggbb', () => {
    for (const value of ['#fff', 'red', 'rgb(0,0,0)', '']) expect(() => relativeLuminance(value)).toThrow(RangeError);
  });
});

describe.each(THEMES)('legibility in the %s theme', (theme) => {
  const surfaces = ['canvas', 'surface', 'fill'] as const;
  const on = (text: ColorToken, surface: ColorToken) => contrastRatio(COLORS[text][theme], COLORS[surface][theme]);

  it.each(['ink', 'muted'] as const)('%s reads as body text (4.5:1) on every surface', (text) => {
    for (const surface of surfaces) expect(on(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['good', 'bad'] as const)('%s reads as text (4.5:1) on every surface', (signal) => {
    for (const surface of surfaces) expect(on(signal, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('text reads on the primary action, on the marker and on the logo\'s pill', () => {
    expect(on('on-primary', 'primary')).toBeGreaterThanOrEqual(4.5);
    expect(on('on-brand', 'brand')).toBeGreaterThanOrEqual(4.5);
    expect(on('on-mark', 'mark')).toBeGreaterThanOrEqual(4.5);
  });

  it('the outline of a control can be found without its label (3:1) on the page and on a sheet', () => {
    expect(on('line-strong', 'canvas')).toBeGreaterThanOrEqual(3);
    expect(on('line-strong', 'surface')).toBeGreaterThanOrEqual(3);
  });

  it('the focus ring is ink, which stands out from every surface', () => {
    for (const surface of surfaces) expect(on('ink', surface)).toBeGreaterThanOrEqual(3);
  });

  it('dim is below body-text contrast on purpose: placeholders and decoration only', () => {
    expect(on('dim', 'canvas')).toBeLessThan(4.5);
    expect(on('dim', 'canvas')).toBeGreaterThanOrEqual(3);
    expect(on('dim', 'surface')).toBeGreaterThanOrEqual(3);
  });
});

describe('the marker', () => {
  it('is one violet in both themes, lighter in the room', () => {
    expect(Math.abs(hue(COLORS.mark.light) - hue(COLORS.mark.dark))).toBeLessThanOrEqual(10);
    expect(hue(COLORS.mark.light)).toBeGreaterThan(255);
    expect(hue(COLORS.mark.light)).toBeLessThan(275);
    expect(relativeLuminance(COLORS.mark.dark)).toBeGreaterThan(relativeLuminance(COLORS.mark.light));
  });

  it('can be a line, a fill or a word: it stands out from the page (3:1) in both themes', () => {
    for (const theme of THEMES) expect(contrastRatio(COLORS.mark[theme], COLORS.canvas[theme])).toBeGreaterThanOrEqual(3);
  });

  it('is the first data colour, so a chart and the interface agree on what violet means', () => {
    expect(COLORS['data-1'].light).toBe(COLORS.mark.light);
  });
});

describe.each(THEMES)('the accent in the %s theme', (theme) => {
  it('reads as text on every surface: it labels, it does not fill', () => {
    for (const surface of ['canvas', 'surface', 'fill'] as const) expect(contrastRatio(COLORS.accent[theme], COLORS[surface][theme])).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * "No colour outside the tokens" (docs/engineering/conventions.md) as a gate: source files of every app and package are
 * read, and a colour written by hand anywhere but this package's token files fails.
 */
describe('colour discipline', () => {
  const SKIP_DIR = new Set(['node_modules', '.next', '.scratch', 'dist', '__tests__', 'migrations']);
  const TOKEN_FILES = new Set(['packages/ui/src/theme.css', 'packages/ui/src/tokens.ts']);
  const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
  const STRAY = [
    { name: 'a hex colour', pattern: /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i },
    { name: 'a colour function', pattern: /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i },
    { name: 'a default palette class', pattern: new RegExp(`\\b[a-z-]+-(?:${PALETTE})-\\d{2,3}\\b`) },
    { name: 'black or white', pattern: /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|divide|decoration|accent|caret)-(?:black|white)\b/ },
    // The default shadows are removed too: only `shadow-raised` and `shadow-overlay` exist, and they follow the theme.
    { name: 'a default shadow class', pattern: /\b(?:drop-)?shadow-(?:2xs|xs|sm|md|lg|xl|2xl)\b/ },
  ];

  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isDirectory()) return SKIP_DIR.has(entry.name) ? [] : sources(join(dir, entry.name));
      return /\.(tsx?|css|mjs)$/.test(entry.name) ? [join(dir, entry.name)] : [];
    });
  }

  function strays(text: string): string[] {
    return text.split('\n').flatMap((line, index) => STRAY.filter(({ pattern }) => pattern.test(line)).map(({ name }) => `line ${index + 1}: ${name}`));
  }

  it('finds no colour written by hand in any app or package', () => {
    const found = [join(ROOT, 'apps'), join(ROOT, 'packages')]
      .flatMap(sources)
      .map((file) => relative(ROOT, file))
      .filter((file) => !TOKEN_FILES.has(file))
      .flatMap((file) => strays(readFileSync(join(ROOT, file), 'utf8')).map((problem) => `${file} ${problem}`));
    expect(found).toEqual([]);
  });

  it('would catch each kind of stray colour', () => {
    expect(strays('color: #0d0e10;')).toEqual(['line 1: a hex colour']);
    expect(strays('<p className="text-[#fff]">')).toEqual(['line 1: a hex colour']);
    expect(strays('background: rgba(0, 0, 0, 0.5);')).toEqual(['line 1: a colour function']);
    expect(strays('fill: oklch(70% 0.1 200);')).toEqual(['line 1: a colour function']);
    expect(strays('<p className="bg-red-500 hover:text-emerald-50">')).toEqual(['line 1: a default palette class']);
    expect(strays('<p className="text-black">')).toEqual(['line 1: black or white']);
    expect(strays('<div className="rounded-xl shadow-2xl">')).toEqual(['line 1: a default shadow class']);
  });

  it('does not mistake tokens, anchors or ordinary words for colours', () => {
    for (const line of ['className="bg-mark/15 text-ink border-line-strong shadow-overlay"', 'href="#results"', 'const label = "issue #12"', 'text-sm leading-none', 'grid-cols-12 gap-2']) {
      expect(strays(line)).toEqual([]);
    }
  });
});
