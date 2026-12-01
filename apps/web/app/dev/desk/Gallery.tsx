'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keyToAction, keymap, presetForm, type PresetKey } from '@hakemli/core';
import { MediaController, MediaStage, prefetchParts, type MediaLabels, type StageProps, type ViewPart } from '@hakemli/forms';
import { Brand, Kbd, cn } from '@hakemli/ui';

const media = (file: string) => `/dev-media/${file}`;
const videoA: ViewPart = { modality: 'video', name: 'video-a.mp4', src: media('video-a.mp4') };
const videoB: ViewPart = { modality: 'video', name: 'video-b.mp4', src: media('video-b.mp4') };
const imageA: ViewPart = { modality: 'image', name: 'image-a.jpg', src: media('image-a.jpg') };
const imageB: ViewPart = { modality: 'image', name: 'image-b.jpg', src: media('image-b.jpg') };
const audioA: ViewPart = { modality: 'audio', name: 'audio-a.m4a', src: media('audio-a.m4a') };
const audioB: ViewPart = { modality: 'audio', name: 'audio-b.mp3', src: media('audio-b.mp3') };
const prompt: ViewPart = { modality: 'text', name: 'prompt', role: 'prompt', text: 'Kontakt baskıdan seçilmiş kareler, ışıklı masada yavaşça yakınlaşan bir çekim. Sıcak ışık, sakin kamera.' };
const firstFrame: ViewPart = { modality: 'image', name: 'first_frame', role: 'first_frame', src: media('reference.jpg') };
const inputs = [prompt, firstFrame];

const CODE_A = 'def total(items):\n    result = 0\n    for item in items:\n        result += item.price * item.count\n    return result\n';
const CODE_B = 'def total(items):\n    return sum(item.price * item.count for item in items)\n';
const LONG_A = Array.from({ length: 14 }, (_, i) => `${i + 1}. Siparişiniz yarın kargoya verilecek; takip numarası e-postanızda.`).join('\n\n');
const LONG_B = Array.from({ length: 14 }, (_, i) => `${i + 1}. Siparişiniz bugün kargoya verildi; takip numarası e-postanızda ve SMS ile geldi.`).join('\n\n');

type Scenario = { key: string; label: string; preset: PresetKey; stage: Omit<StageProps, 'labels' | 'controller' | 'onOverlay'> };

/** Each viewer, single and in a pair, with the synthetic samples in public/dev-media (our own files, not customer media). */
const SCENARIOS: Scenario[] = [
  { key: 'video', label: 'Video', preset: 'binary', stage: { layout: 'single', items: { a: videoA }, inputs } },
  { key: 'image', label: 'Image', preset: 'binary', stage: { layout: 'single', items: { a: imageA }, inputs: [prompt] } },
  { key: 'audio', label: 'Audio', preset: 'rating', stage: { layout: 'single', items: { a: audioA }, inputs: [prompt] } },
  { key: 'markdown', label: 'Markdown', preset: 'rating', stage: { layout: 'single', items: { a: { modality: 'text', name: 'answer-a.md', format: 'markdown', src: media('answer-a.md') } }, inputs: [prompt] } },
  { key: 'code', label: 'Code', preset: 'binary', stage: { layout: 'single', items: { a: { modality: 'text', name: 'code', format: 'code', text: CODE_A } } } },
  { key: 'video-pair', label: 'Video pair', preset: 'ab_tie', stage: { layout: 'pair', items: { a: videoA, b: videoB }, inputs } },
  { key: 'image-pair', label: 'Image pair', preset: 'ab_tie', stage: { layout: 'pair', items: { a: imageA, b: imageB }, inputs: [prompt] } },
  { key: 'audio-pair', label: 'Audio pair', preset: 'ab_tie', stage: { layout: 'pair', items: { a: audioA, b: audioB }, inputs: [prompt] } },
  {
    key: 'text-pair',
    label: 'Text pair',
    preset: 'ab_tie',
    stage: { layout: 'pair', items: { a: { modality: 'text', name: 'a', text: LONG_A }, b: { modality: 'text', name: 'b', text: LONG_B } }, inputs: [prompt] },
  },
  { key: 'code-pair', label: 'Code pair', preset: 'ab', stage: { layout: 'pair', items: { a: { modality: 'text', name: 'a', format: 'code', text: CODE_A }, b: { modality: 'text', name: 'b', format: 'code', text: CODE_B } } } },
  { key: 'reference', label: 'Reference', preset: 'ref_rating', stage: { layout: 'single', items: { a: videoA }, reference: { ...firstFrame, name: 'reference', role: 'reference' }, inputs: [prompt] } },
];

const partsOf = (scenario: Scenario): ViewPart[] => [
  scenario.stage.items.a,
  ...(scenario.stage.items.b ? [scenario.stage.items.b] : []),
  ...(scenario.stage.reference ? [scenario.stage.reference] : []),
  ...(scenario.stage.inputs ?? []),
];

/**
 * The media viewers of the desk, every modality single and in a pair, driven by the real keymap (core) and the real
 * stage (forms). Development only. Its own text is English and written in place; the viewers' words come from the
 * catalog (`desk.media`).
 */
export function Gallery() {
  const t = useTranslations('desk.media');
  const [index, setIndex] = useState(0);
  const [overlay, setOverlay] = useState(false);
  const [last, setLast] = useState<string>('');
  const controller = useMemo(() => new MediaController(), []);
  const scenario = SCENARIOS[index] as Scenario;
  const map = useMemo(() => {
    const result = keymap(presetForm(scenario.preset, { locale: 'tr', layout: scenario.stage.layout }));
    return result.ok ? result.keymap : null;
  }, [scenario]);
  const overlayRef = useRef(false);
  overlayRef.current = overlay;

  const labels: MediaLabels = useMemo(
    () => ({
      a: t('a'),
      b: t('b'),
      reference: t('reference'),
      inputs: t('inputs'),
      loading: t('loading'),
      textFailed: t('textFailed'),
      mediaFailed: t('mediaFailed'),
      noWaveform: t('noWaveform'),
      open: t('open'),
      play: t('play'),
      pause: t('pause'),
      close: t('close'),
      previous: t('previous'),
      next: t('next'),
      audible: t('audible'),
      onlyHere: t('onlyHere'),
      position: (at: number, total: number) => t('position', { index: at, total }),
      magnifier: t('magnifier'),
      magnifierHint: t('magnifierHint'),
      expand: (place: string) => t('expand', { place }),
      beforeAfter: t('beforeAfter'),
      before: t('before'),
      after: t('after'),
      wipeHandle: t('wipeHandle'),
    }),
    [t],
  );

  // The next scenario's files are fetched while this one is on screen, as the desk does with the next task.
  useEffect(() => prefetchParts(partsOf(SCENARIOS[(index + 1) % SCENARIOS.length] as Scenario), document), [index]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!map) return;
      // A key sent to the window itself has no element to look inside.
      const target = event.target;
      const typing = target instanceof Element && Boolean(target.closest('input, textarea, [contenteditable="true"]'));
      const action = keyToAction(event, { typing, overlay: overlayRef.current ? 'inputs' : null, focused: null }, map);
      if (!action) return;
      setLast(action.kind === 'answer' ? `answer ${action.option}` : action.kind === 'score' ? `score ${action.value}` : action.kind);
      if (action.kind === 'nextTask' || action.kind === 'prevTask') {
        event.preventDefault();
        setIndex((value) => (value + (action.kind === 'nextTask' ? 1 : SCENARIOS.length - 1)) % SCENARIOS.length);
        return;
      }
      if (controller.handle(action.kind)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [map, controller]);

  const onOverlay = useCallback((open: boolean) => setOverlay(open), []);

  return (
    <div data-theme="dark" data-skin="room" className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3">
        <Brand className="text-sm" />
        <nav aria-label="Scenarios" className="flex flex-wrap gap-1">
          {SCENARIOS.map((item, at) => (
            <button
              key={item.key}
              type="button"
              aria-current={at === index ? 'true' : undefined}
              onClick={() => setIndex(at)}
              className={cn('h-8 rounded-md px-2.5 text-[0.8125rem] whitespace-nowrap transition-colors duration-100', at === index ? 'bg-mark font-medium text-on-mark' : 'text-muted hover:bg-fill hover:text-ink')}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <p className="ml-auto flex items-center gap-2 font-mono text-[0.75rem] text-muted" aria-live="polite">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd> scenario · last key: <span className="text-ink">{last || '-'}</span>
        </p>
      </header>
      <main className="min-h-0 flex-1 p-4">
        <MediaStage key={scenario.key} {...scenario.stage} labels={labels} controller={controller} onOverlay={onOverlay} />
      </main>
      <footer className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-[0.75rem] text-muted">
        {[
          ['Space', 'play'],
          ['R', 'restart'],
          ['M', 'mute'],
          ['Z', 'magnifier'],
          ['X', 'switch A/B'],
          [', .', 'frame'],
          ['[ ]', 'speed'],
          ['I', 'inputs'],
        ].map(([key, what]) => (
          <span key={key} className="flex items-center gap-1.5">
            <Kbd>{key}</Kbd> {what}
          </span>
        ))}
      </footer>
    </div>
  );
}
