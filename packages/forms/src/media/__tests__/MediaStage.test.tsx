import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MediaController } from '../controller';
import { MediaStage, isHeard, type StageProps } from '../MediaStage';
import { WipeView, clock } from '../views';
import { LABELS } from './labels';

const stage = (props: Omit<StageProps, 'labels' | 'controller'>) => renderToStaticMarkup(<MediaStage {...props} labels={LABELS} controller={new MediaController()} />);
const video = (name: string) => ({ modality: 'video' as const, name, src: `/media/${name}` });

describe('MediaStage foot bars as radios', () => {
  const foot = (chosen: boolean) => ({ cap: '←', text: 'Bunu seç', name: 'Bunu seç: A', chosen, selected: 'Seçildi' });
  const pair = { layout: 'pair' as const, items: { a: video('a.mp4'), b: video('b.mp4') }, onPick: () => undefined, footLabel: 'Hangisi daha iyi?' };

  it('puts the bars in one radiogroup named by the question; the chosen one is checked, says so and outlines its card', () => {
    const out = stage({ ...pair, foot: { a: foot(true), b: { ...foot(false), name: 'Bunu seç: B' } } });
    expect(out).toContain('role="radiogroup" aria-label="Hangisi daha iyi?"');
    expect(out.match(/role="radio"/g)).toHaveLength(2);
    expect(out).toContain('aria-checked="true"');
    expect(out).toContain('aria-checked="false"');
    expect(out).toContain('<span>Seçildi</span>');
    expect(out.match(/<span>Bunu seç<\/span>/g)).toHaveLength(1);
    expect(out).toContain('border-mark bg-mark');
  });

  it('keeps a bar without a chosen state a plain button, in no group', () => {
    const out = stage({ ...pair, foot: { a: { text: 'x', name: 'x' }, b: { text: 'y', name: 'y' } } });
    expect(out).not.toContain('role="radio"');
    expect(out).not.toContain('radiogroup');
  });
});

describe('MediaStage', () => {
  it('shows one item without side names', () => {
    const out = stage({ layout: 'single', items: { a: video('a.mp4') } });
    expect(out.match(/<video/g)).toHaveLength(1);
    expect(out).toContain('loop=""');
    expect(out).not.toContain('<figcaption');
  });

  it('shows a pair side by side, named A and B, with only A\'s sound heard at first', () => {
    const out = stage({ layout: 'pair', items: { a: video('a.mp4'), b: video('b.mp4') } });
    expect(out.match(/<video/g)).toHaveLength(2);
    expect(out).toContain('@xl:grid-cols-2');
    expect(out.match(/<figcaption[^>]*>/g)).toHaveLength(2);
    expect(out.match(new RegExp(`aria-label="${LABELS.audible}"`, 'g'))).toHaveLength(1);
  });

  it('pins the reference beside the items and lists the inputs by role', () => {
    const out = stage({
      layout: 'single',
      items: { a: video('a.mp4') },
      reference: { modality: 'image', name: 'reference', role: 'reference', src: '/media/ref.jpg' },
      inputs: [
        { modality: 'text', name: 'prompt', role: 'prompt', text: 'Mutfakta ürünü anlatan bir kadın' },
        { modality: 'image', name: 'first_frame', role: 'first_frame', src: '/media/first.jpg' },
      ],
    });
    expect(out).toContain(`>${LABELS.reference}</figcaption>`);
    expect(out).toContain(`aria-label="${LABELS.inputs}"`);
    expect(out).toContain('>prompt<');
    expect(out).toContain('Mutfakta ürünü anlatan bir kadın');
    expect(out).toContain('src="/media/first.jpg"');
  });

  it('highlights what only one side of a text pair says', () => {
    const out = stage({
      layout: 'pair',
      items: { a: { modality: 'text', name: 'a', text: 'Siparişiniz yarın gelir.' }, b: { modality: 'text', name: 'b', text: 'Siparişiniz bugün gelir.' } },
    });
    expect(out).toContain('>yarın </mark>');
    expect(out).toContain('>bugün </mark>');
  });
});

describe('the magnifier', () => {
  const picture = (name: string) => ({ modality: 'image' as const, name, src: `/media/${name}` });

  it('shows its toggle, on by default and named, only when an image is on the stage', () => {
    const out = stage({ layout: 'pair', items: { a: picture('a.jpg'), b: picture('b.jpg') } });
    expect(out).toContain('aria-pressed="true"');
    expect(out).toContain(`${LABELS.magnifier}<`);
    // A pointer's tool: touch does not get it.
    expect(out).toContain('pointer-coarse:hidden');
    expect(stage({ layout: 'pair', items: { a: video('a.mp4'), b: video('b.mp4') } })).not.toContain('aria-pressed');
  });

  it('shows it for a reference image beside video items', () => {
    const out = stage({ layout: 'single', items: { a: video('a.mp4') }, reference: { modality: 'image', name: 'ref', src: '/media/ref.jpg' } });
    expect(out).toContain('aria-pressed="true"');
  });

  it('gives each image card an expand button named by its place, never by its file', () => {
    const out = stage({ layout: 'pair', items: { a: picture('secret-a.jpg'), b: picture('b.jpg') } });
    expect(out).toContain(`aria-label="${LABELS.expand('A')}"`);
    expect(out).toContain(`aria-label="${LABELS.expand('B')}"`);
    const set = stage({ layout: 'set', items: { a: picture('1.jpg'), b: picture('2.jpg'), c: picture('3.jpg') } });
    expect(set).toContain(`aria-label="${LABELS.expand('3')}"`);
    // An image reference keeps its own card (and its button) when the items are not images: no wipe then.
    const ref = stage({ layout: 'single', items: { a: video('a.mp4') }, reference: picture('r.jpg') });
    expect(ref).toContain(`aria-label="${LABELS.expand(LABELS.reference)}"`);
    expect(stage({ layout: 'pair', items: { a: video('a.mp4'), b: video('b.mp4') } })).not.toContain(LABELS.expand('A'));
  });

  it('draws no lens or rectangle until the pointer is over an image', () => {
    const out = stage({ layout: 'pair', items: { a: picture('a.jpg'), b: picture('b.jpg') } });
    expect(out).not.toContain(LABELS.magnifierHint);
    expect(out).not.toContain('pointer-events-none fixed');
  });
});

describe('clock', () => {
  it('writes seconds as m:ss', () => {
    expect([0, 7.9, 65, 600, Number.NaN].map(clock)).toEqual(['0:00', '0:07', '1:05', '10:00', '0:00']);
  });
});

describe('isHeard', () => {
  it('lets a single item be heard unless muted, and only the chosen side of a pair', () => {
    expect(isHeard('a', { pair: false, audible: 'a', muted: false })).toBe(true);
    expect(isHeard('a', { pair: false, audible: 'a', muted: true })).toBe(false);
    expect(isHeard('a', { pair: true, audible: 'b', muted: false })).toBe(false);
    expect(isHeard('b', { pair: true, audible: 'b', muted: false })).toBe(true);
    expect(isHeard('b', { pair: true, audible: 'b', muted: true })).toBe(false);
  });
});

describe('a set on the stage', () => {
  it('shows every item in a grid, numbered by place, with one item\'s sound heard', () => {
    const out = stage({ layout: 'set', items: { a: video('a.mp4'), b: video('b.mp4'), c: video('c.mp4'), d: video('d.mp4') } });
    expect(out.match(/<video/g)).toHaveLength(4);
    expect(out.match(/<figcaption[^>]*>/g)).toHaveLength(4);
    for (const digit of ['1', '2', '3', '4']) expect(out).toContain(`>${digit}</kbd>`);
    expect(out).not.toContain(`>${LABELS.a}<`);
    expect(out).toContain('auto-rows-fr');
    expect(out.match(new RegExp(`aria-label="${LABELS.audible}"`, 'g'))).toHaveLength(1);
  });

  it('lays out three, five and eight items on a grid of their own, and reads a set\'s texts side by side without a diff', () => {
    const items = (n: number) => Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, n).map((slot) => [slot, video(`${slot}.mp4`)])) as StageProps['items'];
    expect(stage({ layout: 'set', items: items(3) })).toContain('@xl:grid-cols-3');
    expect(stage({ layout: 'set', items: items(5) }).match(/<video/g)).toHaveLength(5);
    expect(stage({ layout: 'set', items: items(8) })).toContain('@xl:grid-cols-4');
    const texts = stage({ layout: 'set', items: { a: { modality: 'text', name: 'a', text: 'Yarın gelir.' }, b: { modality: 'text', name: 'b', text: 'Bugün gelir.' }, c: { modality: 'text', name: 'c', text: 'Haftaya gelir.' } } });
    for (const text of ['Yarın gelir.', 'Bugün gelir.', 'Haftaya gelir.']) expect(texts).toContain(text);
    expect(texts).not.toContain('<mark');
  });

  it('is a pair when a pair is asked for, whatever else the task holds', () => {
    const out = stage({ layout: 'pair', items: { a: video('a.mp4'), b: video('b.mp4'), c: video('c.mp4') } });
    expect(out.match(/<video/g)).toHaveLength(2);
  });
});

describe('what a set\'s items were named', () => {
  it('is said on the item, beside its number, and on no other', () => {
    const out = stage({ layout: 'set', items: { a: video('a.mp4'), b: video('b.mp4'), c: video('c.mp4') }, marks: { b: '1.', c: 'En kötü' } });
    const captions = [...out.matchAll(/<figcaption[^>]*>(.*?)<\/figcaption>/g)].map((m) => (m[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    expect(captions).toEqual(['1', '2 1.', '3 En kötü']);
  });
});

describe('the item being answered', () => {
  it('is marked on the stage, and only it', () => {
    const marked = (props: Partial<StageProps>) =>
      [...stage({ layout: 'set', items: { a: video('a.mp4'), b: video('b.mp4'), c: video('c.mp4') }, ...props }).matchAll(/<figure[^>]*>\s*<figcaption class="([^"]*)"/g)].map((m) => (m[1] ?? '').includes('text-ink'));
    expect(marked({ active: 'b' })).toEqual([false, true, false]);
    // Items with a score on them are not all marked: only the one being scored.
    expect(marked({ active: 'b', marks: { a: '80', b: '50' } })).toEqual([false, true, false]);
    // Without an item being answered, every item that has its word is (a ranking).
    expect(marked({ marks: { a: '1.', c: '2.' } })).toEqual([true, false, true]);
  });
});

describe('on a phone', () => {
  it('shows a pair or a set in turn, sliding, and stands them side by side from a tablet up', () => {
    const slides = (out: string) => (out.match(/w-\[85%\] shrink-0 snap-center @xl:w-auto/g) ?? []).length;
    const pair = stage({ layout: 'pair', items: { a: video('a.mp4'), b: video('b.mp4') } });
    expect(pair).toContain('flex snap-x snap-mandatory overflow-x-auto @xl:grid @xl:overflow-visible @xl:grid-cols-2');
    expect(slides(pair)).toBe(2);
    const set = stage({ layout: 'set', items: { a: video('a.mp4'), b: video('b.mp4'), c: video('c.mp4') } });
    expect(set).toContain('@xl:grid-cols-3');
    expect(slides(set)).toBe(3);
    // One item has nothing to slide to.
    expect(slides(stage({ layout: 'single', items: { a: video('a.mp4') } }))).toBe(0);
  });

  it('keeps a pinned reference to a share of the height above the items', () => {
    const out = stage({ layout: 'pair', items: { a: video('a.mp4'), b: video('b.mp4') }, reference: { modality: 'image', name: 'reference', src: '/media/ref.jpg' } });
    expect(out).toContain('max-h-[25%]');
  });
});

describe('the before/after wipe', () => {
  const image = (name: string) => ({ modality: 'image' as const, name, src: `/media/${name}` });
  const reference = { modality: 'image' as const, name: 'reference', role: 'reference', src: '/media/ref.jpg' };

  it('turns each image item into a wipe against an image reference, with captions and a named slider handle', () => {
    const out = stage({ layout: 'pair', items: { a: image('a.jpg'), b: image('b.jpg') }, reference });
    expect(out).toMatch(new RegExp(`aria-pressed="true"[^>]*>${LABELS.beforeAfter}<`));
    expect(out.match(/data-wipe-handle/g)).toHaveLength(2);
    expect(out.match(/role="slider"/g)).toHaveLength(2);
    expect(out.match(new RegExp(`aria-label="${LABELS.wipeHandle}"`, 'g'))).toHaveLength(2);
    expect(out.match(/aria-valuenow="50"/g)).toHaveLength(2);
    expect(out.match(new RegExp(`>${LABELS.before}<`, 'g'))).toHaveLength(2);
    expect(out.match(new RegExp(`>${LABELS.after}<`, 'g'))).toHaveLength(2);
    // Both pictures of a card, the reference clipped at the divider.
    expect(out.match(/src="\/media\/ref\.jpg"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(out).toContain('clip-path:inset(0 50% 0 0)');
    // The reference has no card of its own: its thumbnail is in the strip.
    expect(out).not.toContain(`>${LABELS.reference}</figcaption>`);
    // On touch the wipe card still opens full screen.
    expect(out).toContain(`aria-label="${LABELS.expand('A')}"`);
    expect(out).toContain(`aria-label="${LABELS.inputs}"`);
  });

  it('leaves the magnifier unpressed by default while the wipe shows, and pressed without it', () => {
    const toggle = (out: string) => out.match(new RegExp(`<button[^>]*aria-pressed="(true|false)"[^>]*>(?:(?!</button>)[\\s\\S])*?${LABELS.magnifier}<`))?.[1];
    expect(toggle(stage({ layout: 'pair', items: { a: image('a.jpg'), b: image('b.jpg') }, reference }))).toBe('false');
    expect(toggle(stage({ layout: 'pair', items: { a: image('a.jpg'), b: image('b.jpg') } }))).toBe('true');
  });

  it('has no toggle and no handle without an image reference or with items that are not images', () => {
    for (const props of [
      { layout: 'pair' as const, items: { a: image('a.jpg'), b: image('b.jpg') } },
      { layout: 'single' as const, items: { a: video('a.mp4') }, reference },
      { layout: 'single' as const, items: { a: image('a.jpg') }, reference: { ...reference, modality: 'text' as const, text: 'x', src: undefined } },
    ]) {
      const out = stage(props);
      expect(out).not.toContain(LABELS.beforeAfter);
      expect(out).not.toContain('data-wipe-handle');
    }
  });

  it('wipes every item of a set against its reference (multi_ref), for each set size', () => {
    for (const size of [2, 3, 4, 8]) {
      const items = Object.fromEntries('abcdefgh'.slice(0, size).split('').map((slot) => [slot, image(`${slot}.jpg`)])) as unknown as StageProps['items'];
      const out = stage({ layout: 'set', items, reference });
      expect(out.match(/data-wipe-handle/g)).toHaveLength(size);
    }
  });

  it('shows the item as a plain picture, never crashes, when a wipe has no reference (P2-13)', () => {
    const out = renderToStaticMarkup(<WipeView part={image('a.jpg')} labels={LABELS} position={50} onPosition={() => undefined} />);
    expect(out).toContain('src="/media/a.jpg"');
    expect(out).not.toContain('data-wipe-handle');
  });
});
