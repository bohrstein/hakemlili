import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLORS, CONSOLE_COLORS, DATA_COLORS, contrastRatio, relativeLuminance, type ColorToken } from '../tokens';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

const css = readFileSync(join(SRC, 'theme.css'), 'utf8');

/** The four looks: paper and the room (the default skin), day and night (the console skin, D-051). */
const LOOKS = [
  { name: 'paper', skin: 'default', theme: 'light', colors: COLORS },
  { name: 'room', skin: 'default', theme: 'dark', colors: COLORS },
  { name: 'day', skin: 'console', theme: 'light', colors: CONSOLE_COLORS },
  { name: 'night', skin: 'console', theme: 'dark', colors: CONSOLE_COLORS },
] as const;

/** The text of one block of theme.css: from its selector to the closing brace (declarations hold no braces). */
function blockOf(selectorStart: string): string {
  const at = css.indexOf(selectorStart);
  expect(at, selectorStart).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('\n  }', at));
}

/** Each token written once in a block: the light value, then the dark one. */
function declaredIn(block: string) {
  return Object.fromEntries(
    [...block.matchAll(/--hk-([a-z0-9-]+): color-mix\(in srgb, (#[0-9a-f]{6}), (#[0-9a-f]{6}) var\(--hk-dark\)\);/g)].map((m) => [m[1], { light: m[2], dark: m[3] }]),
  );
}

describe('tokens', () => {
  it('has the same colours in the stylesheet and in tokens.ts: paper and room, day and night', () => {
    expect(declaredIn(blockOf(':root,\n  [data-theme],\n  [data-skin=\'room\'] {'))).toEqual(COLORS);
    expect(declaredIn(blockOf('[data-skin=\'console\'] {'))).toEqual(CONSOLE_COLORS);
  });

  it('gives every token a value in every skin', () => {
    expect(Object.keys(CONSOLE_COLORS).sort()).toEqual(Object.keys(COLORS).sort());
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
    expect(blockOf(":root,\n  [data-theme],\n  [data-skin='room'] {")).toContain('--hk-canvas:');
  });

  it('puts the console skin after the default block, so it wins on an element that has both, and keeps the text colour', () => {
    expect(css.indexOf("[data-skin='console'] {")).toBeGreaterThan(css.indexOf("[data-skin='room'] {"));
    expect(blockOf("[data-skin='console'] {")).toContain('color: var(--hk-ink);');
  });

  it('changes corners and titles in the console skin only, through variables the utilities read', () => {
    const base = blockOf(":root,\n  [data-theme],\n  [data-skin='room'] {");
    const skin = blockOf("[data-skin='console'] {");
    expect(base).toContain('--hk-radius-panel: 0.5rem;');
    expect(base).toContain('--hk-font-title: var(--font-serif);');
    expect(base).toContain('--hk-title-weight: 400;');
    expect(base).not.toContain('--radius-');
    expect(skin).toContain('--radius-lg: 0.25rem;');
    expect(skin).toContain('--radius-md: 0.25rem;');
    expect(skin).toContain('--hk-radius-panel: 0.375rem;');
    expect(skin).toContain('--hk-font-title: var(--font-sans);');
    expect(skin).toContain('--hk-title-weight: 600;');
    expect(skin).toContain('--hk-shadow-raised: 0 0 #0000;');
    expect(css).toMatch(/@utility type-title \{\s*font-family: var\(--hk-font-title\);/);
    expect(css).toMatch(/@utility type-heading \{\s*font-family: var\(--hk-font-title\);/);
  });
});

/** `color-mix(in srgb, tone share%, base)` as a #rrggbb: what a 12 % tint of a tone looks like over a surface. */
function tint(tone: string, base: string, share: number): string {
  const part = (at: number) => Math.round(Number.parseInt(tone.slice(at, at + 2), 16) * share + Number.parseInt(base.slice(at, at + 2), 16) * (1 - share));
  return `#${[1, 3, 5].map((at) => part(at).toString(16).padStart(2, '0')).join('')}`;
}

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

const NEUTRALS = ['canvas', 'surface', 'fill', 'line', 'line-strong', 'ink', 'muted', 'dim', 'primary', 'on-primary', 'brand', 'on-brand', 'chrome', 'select', 'wash', 'nav'] as const;
/** The neutrals of the console skin: not 'primary', 'select' and 'nav', which are the blue itself. */
const SLATE = ['canvas', 'surface', 'fill', 'line', 'line-strong', 'ink', 'muted', 'dim', 'on-primary', 'brand', 'on-brand', 'chrome'] as const;

/** The analysis theme (D-045): a black-and-white interface, so that colour belongs to the data. */
describe.each(LOOKS.filter((look) => look.skin === 'default'))('the analysis theme in $name', ({ theme, colors }) => {
  it('keeps the interface grey: no neutral carries a colour of its own', () => {
    for (const name of NEUTRALS) expect(saturation(colors[name][theme]), name).toBeLessThanOrEqual(0.06);
  });

  it('carries black text on every light data colour (2 to 6), and the violet one takes the marker\'s text', () => {
    for (const name of DATA_COLORS.slice(1)) expect(contrastRatio(colors['on-data'][theme], colors[name][theme]), name).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors['on-mark'].light, colors['data-1'][theme])).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * The console skin (D-051): a blue-slate palette for the company console and staff ops. Its neutrals carry a colour of
 * their own, but only a narrow one: this is legitimate because D-051 records it, and only in this skin.
 */
const SLATE_HUE = { min: 215, max: 250 };
const SLATE_SATURATION = 0.45;

describe.each(LOOKS.filter((look) => look.skin === 'console'))('the console skin in $name', ({ theme, colors }) => {
  it('keeps its neutrals in one blue-slate hue band (215 to 250 degrees, at most 45 % saturated), or plain white', () => {
    for (const name of SLATE) {
      const value = colors[name][theme];
      const s = saturation(value);
      expect(s, name).toBeLessThanOrEqual(SLATE_SATURATION);
      if (s > 0.01) {
        expect(hue(value), name).toBeGreaterThanOrEqual(SLATE_HUE.min);
        expect(hue(value), name).toBeLessThanOrEqual(SLATE_HUE.max);
      }
    }
  });

  it('is one blue for the marker, the primary action and links, and selection is blue too', () => {
    for (const name of ['mark', 'primary', 'nav', 'select'] as const) {
      expect(hue(colors[name][theme]), name).toBeGreaterThanOrEqual(205);
      expect(hue(colors[name][theme]), name).toBeLessThanOrEqual(235);
    }
    expect(colors.primary[theme]).toBe(colors.mark[theme]);
    expect(colors.nav[theme]).toBe(colors.mark[theme]);
  });

  it('keeps the news label purple, so amber is free to mean warning', () => {
    expect(hue(colors.accent[theme])).toBeGreaterThanOrEqual(255);
    expect(hue(colors.accent[theme])).toBeLessThanOrEqual(285);
  });

  it('keeps the status hues apart from the selection blue: info (cyan) is at least 15 degrees from nav', () => {
    expect(Math.abs(hue(colors.info[theme]) - hue(colors.nav[theme]))).toBeGreaterThanOrEqual(15);
    for (const name of ['good', 'bad', 'warn'] as const) expect(Math.abs(hue(colors[name][theme]) - hue(colors.nav[theme])), name).toBeGreaterThanOrEqual(60);
  });

  it('carries one dark text colour on all six data colours; the first is the marker\'s blue', () => {
    for (const name of DATA_COLORS) expect(contrastRatio(colors['on-data'][theme], colors[name][theme]), name).toBeGreaterThanOrEqual(4.5);
    expect(hue(colors['data-1'][theme])).toBeCloseTo(hue(colors.mark.dark), -1);
  });
});

/** The status tones (D-051): the state of a thing, each its own hue in every look, never the selection blue. */
describe.each(LOOKS)('the status tones in $name', ({ theme, colors }) => {
  const TONES = ['good', 'bad', 'warn', 'info'] as const;
  const dist = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

  it('are green, red, amber and cyan', () => {
    expect(hue(colors.good[theme])).toBeGreaterThanOrEqual(80);
    expect(hue(colors.good[theme])).toBeLessThanOrEqual(150);
    expect(hue(colors.bad[theme]) < 10 || hue(colors.bad[theme]) > 340).toBe(true);
    expect(hue(colors.warn[theme])).toBeGreaterThanOrEqual(25);
    expect(hue(colors.warn[theme])).toBeLessThanOrEqual(55);
    expect(hue(colors.info[theme])).toBeGreaterThanOrEqual(185);
    expect(hue(colors.info[theme])).toBeLessThanOrEqual(205);
  });

  it('are at least 30 degrees apart from each other', () => {
    for (const a of TONES) for (const b of TONES) if (a < b) expect(dist(hue(colors[a][theme]), hue(colors[b][theme])), `${a} and ${b}`).toBeGreaterThanOrEqual(30);
  });
});

describe.each(LOOKS)('the data colours in $name', ({ theme, colors }) => {
  it('are six hues, each its own, the same in both themes', () => {
    const hues = DATA_COLORS.map((name) => Math.round(hue(colors[name][theme])));
    expect(new Set(hues).size).toBe(DATA_COLORS.length);
    for (const name of DATA_COLORS) expect(colors[name].light).toBe(colors[name].dark);
  });
});

describe('the desk stays the room', () => {
  const DESK_ROOTS = [
    'packages/forms/src/desk/Desk.tsx',
    'apps/web/components/studies/PreviewPanel.tsx',
    'apps/web/app/d/[study]/layout.tsx',
    'apps/web/app/d/[study]/page.tsx',
    'apps/web/app/dev/desk/Gallery.tsx',
    'apps/web/app/dev/forms/FormsGallery.tsx',
    'apps/web/app/dev/ui/Showcase.tsx',
  ];

  it('names data-skin="room" next to every data-theme="dark" that is a desk', () => {
    for (const file of DESK_ROOTS) {
      const lines = readFileSync(join(ROOT, file), 'utf8').split('\n').filter((line) => line.includes('data-theme="dark"'));
      expect(lines.length, file).toBeGreaterThan(0);
      for (const line of lines) expect(line, file).toContain('data-skin="room"');
    }
  });

  it('is recomputed by the default block, which lists the room skin, and is no console selector', () => {
    expect(blockOf(":root,\n  [data-theme],\n  [data-skin='room'] {")).toContain('--hk-canvas:');
    expect(css).not.toMatch(/\[data-skin='console'\][^{,]*\[data-theme/);
  });

  it('puts the skin on the console and staff frames', () => {
    for (const file of ['apps/web/components/console/ConsoleFrame.tsx', 'apps/web/components/ops/OpsFrame.tsx']) {
      expect(readFileSync(join(ROOT, file), 'utf8'), file).toContain('data-skin="console"');
    }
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

describe.each(LOOKS)('legibility in $name', ({ theme, colors, skin }) => {
  const surfaces = ['canvas', 'surface', 'fill'] as const;
  const on = (text: ColorToken, surface: ColorToken) => contrastRatio(colors[text][theme], colors[surface][theme]);

  it.each(['ink', 'muted'] as const)('%s reads as body text (4.5:1) on every surface', (text) => {
    for (const surface of surfaces) expect(on(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['good', 'bad', 'warn', 'info'] as const)('%s reads as text (4.5:1) on every surface', (signal) => {
    for (const surface of surfaces) expect(on(signal, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['good', 'bad', 'warn', 'info'] as const)('%s reads as text on its own 12 % tint (a badge) over the page and over a sheet', (signal) => {
    for (const surface of ['canvas', 'surface'] as const) expect(contrastRatio(colors[signal][theme], tint(colors[signal][theme], colors[surface][theme], 0.12)), surface).toBeGreaterThanOrEqual(4.5);
  });

  it('ink and muted are two clear steps: ink is at least 1.6 times as contrasty as muted on a sheet', () => {
    expect(on('ink', 'surface') / on('muted', 'surface')).toBeGreaterThanOrEqual(skin === 'console' ? 1.6 : 1.5);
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

  it('in the console skin, ink, muted and nav read (4.5:1) on chrome, select and wash', () => {
    if (skin !== 'console') return;
    for (const text of ['ink', 'muted', 'nav'] as const) for (const surface of ['chrome', 'select', 'wash'] as const) expect(on(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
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

describe('the marker in paper and the room', () => {
  it('is one violet in both themes, lighter in the room', () => {
    expect(Math.abs(hue(COLORS.mark.light) - hue(COLORS.mark.dark))).toBeLessThanOrEqual(10);
    expect(hue(COLORS.mark.light)).toBeGreaterThan(255);
    expect(hue(COLORS.mark.light)).toBeLessThan(275);
    expect(relativeLuminance(COLORS.mark.dark)).toBeGreaterThan(relativeLuminance(COLORS.mark.light));
  });

  it('is the first data colour, so a chart and the interface agree on what violet means', () => {
    expect(COLORS['data-1'].light).toBe(COLORS.mark.light);
  });
});

describe.each(LOOKS)('the marker and the accent in $name', ({ theme, colors }) => {
  it('can be a line, a fill or a word: the marker stands out from the page (3:1)', () => {
    expect(contrastRatio(colors.mark[theme], colors.canvas[theme])).toBeGreaterThanOrEqual(3);
  });

  it('reads as text on every surface: the accent labels, it does not fill', () => {
    for (const surface of ['canvas', 'surface', 'fill'] as const) expect(contrastRatio(colors.accent[theme], colors[surface][theme])).toBeGreaterThanOrEqual(4.5);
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
