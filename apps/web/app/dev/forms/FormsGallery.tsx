'use client';

import { useCallback, useMemo, useState } from 'react';
import { PRESET_KEYS, PRESETS, estimateSeconds, fnv1a, formWarnings, keysPerTask, presetForm, resolveForm, type FormDefinition, type Layout, type PresetKey } from '@hakemli/core';
import { Desk, type DeskTask, type Submission, type ViewPart } from '@hakemli/forms';
import { Brand, Kbd, cn } from '@hakemli/ui';
import { useDeskLabels } from '@/lib/useDeskLabels';

const media = (file: string) => `/dev-media/${file}`;
const video = (file: string): ViewPart => ({ modality: 'video', name: file, src: media(file) });
const image = (file: string): ViewPart => ({ modality: 'image', name: file, src: media(file) });
const audio = (file: string): ViewPart => ({ modality: 'audio', name: file, src: media(file) });
const text = (name: string, value: string, format: 'plain' | 'markdown' | 'code' = 'plain'): ViewPart => ({ modality: 'text', name, text: value, format });
const prompt: ViewPart = { modality: 'text', name: 'prompt', role: 'prompt', text: 'Kontakt baskıdan seçilmiş kareler, ışıklı masada yavaşça yakınlaşan bir çekim.' };
const firstFrame: ViewPart = { modality: 'image', name: 'first_frame', role: 'first_frame', src: media('reference.jpg') };
const reference: ViewPart = { ...firstFrame, name: 'reference', role: 'reference' };

/** Single tasks, one of each modality, so a form is seen on every kind of output. */
const SINGLE: Omit<DeskTask, 'id'>[] = [
  { items: { a: video('video-a.mp4') }, inputs: [prompt, firstFrame], fields: [{ label: 'family', value: 'ugc' }, { label: 'duration_s', value: '6' }] },
  { items: { a: image('image-a.jpg') }, inputs: [prompt], fields: [{ label: 'family', value: 'product' }] },
  { items: { a: audio('audio-a.m4a') }, inputs: [prompt], fields: [{ label: 'family', value: 'voice' }] },
  { items: { a: text('answer', 'Merhaba! Siparişiniz yarın kargoya verilecek. Takip numarası e-postanızda.') }, inputs: [prompt], fields: [{ label: 'family', value: 'support' }] },
];
const PAIR: Omit<DeskTask, 'id'>[] = [
  { items: { a: video('video-a.mp4'), b: video('video-b.mp4') }, inputs: [prompt] },
  { items: { a: image('image-a.jpg'), b: image('image-b.jpg') }, inputs: [prompt] },
  { items: { a: audio('audio-a.m4a'), b: audio('audio-b.mp3') }, inputs: [prompt] },
  { items: { a: text('a', 'Siparişiniz yarın kargoya verilecek.'), b: text('b', 'Siparişiniz bugün kargoya verildi.') }, inputs: [prompt] },
];

/** A set's tasks: four items of one case, each kind of output once. */
const SET: Omit<DeskTask, 'id'>[] = [
  { items: { a: image('image-a.jpg'), b: image('image-b.jpg'), c: image('reference.jpg'), d: image('image-a.jpg') }, inputs: [prompt] },
  { items: { a: video('video-a.mp4'), b: video('video-b.mp4'), c: video('video-a.mp4'), d: video('video-b.mp4') }, inputs: [prompt] },
  {
    items: {
      a: text('a', 'Siparişiniz yarın kargoya verilecek.'),
      b: text('b', 'Siparişiniz bugün kargoya verildi.'),
      c: text('c', 'Kargonuz yolda, yarın kapınızda.'),
      d: text('d', 'Siparişiniz hazırlanıyor.'),
    },
    inputs: [prompt],
  },
];

const REVIEWER = 'reviewer@example.com';

/** A set's order on screen, drawn from the reviewer and the task as the database draws it per reviewer (D-043). */
function setOrder(id: string, size: number): string {
  const slots = 'abcdefgh'.slice(0, size).split('');
  return slots.sort((x, y) => fnv1a(`${REVIEWER}:${id}:${x}`) - fnv1a(`${REVIEWER}:${id}:${y}`)).join('');
}

/** Tasks for a preset; a pair's side order is a hash of the reviewer and the task (rule 8: random, and recorded). */
function tasksFor(preset: PresetKey, layout: Layout, size: number): DeskTask[] {
  const base = layout === 'pair' ? PAIR : layout === 'set' ? SET : SINGLE;
  return base.map((task, index) => {
    const id = `${preset}-${layout}-${index + 1}`;
    // A set shows as many items as its form says.
    const items = layout === 'set' ? (Object.fromEntries(Object.entries(task.items).slice(0, size)) as DeskTask['items']) : task.items;
    return {
      ...task,
      id,
      items,
      flipped: layout === 'pair' && fnv1a(`${REVIEWER}:${id}`) % 2 === 1,
      ...(layout === 'set' ? { presented: setOrder(id, size) } : {}),
      ...(PRESETS[preset].reference ? { reference } : {}),
    };
  });
}

/** The old Review Desk form, as the study spec would write it: binary, free tags, a note. */
const REVIEW_DESK = resolveForm({ preset: 'binary', questions: [{}, { type: 'multi', key: 'focus_points', label: 'Odak noktaları' }, { type: 'text', key: 'notes', label: 'Not' }] }, { locale: 'tr' });

type Choice = { key: string; label: string; form: FormDefinition; layout: Layout; preset: PresetKey };

const CHOICES: Choice[] = [
  ...PRESET_KEYS.flatMap((preset) =>
    PRESETS[preset].layouts.map((layout) => ({ key: `${preset}-${layout}`, label: PRESETS[preset].layouts.length > 1 ? `${preset} (${layout})` : preset, form: presetForm(preset, { locale: 'tr', layout }), layout, preset })),
  ),
  ...(REVIEW_DESK.ok ? [{ key: 'review-desk', label: 'review desk form', form: REVIEW_DESK.form, layout: 'single' as const, preset: 'binary' as const }] : []),
  { key: 'min-view', label: 'binary, 3 s view', form: { ...presetForm('binary', { locale: 'tr' }), behaviour: { minViewMs: 3000, autoAdvance: true, allowSkip: false } }, layout: 'single', preset: 'binary' },
];

/**
 * Every preset on the real desk, in preview mode: nothing is written. Beside it, what the form editor will show
 * (rule 6: seconds and keys per task, warnings) and what each submission would have written, side order included
 * (rule 8). Development only; its own text is English and written in place.
 */
export function FormsGallery() {
  const labels = useDeskLabels();
  const [chosen, setChosen] = useState(CHOICES[0]?.key ?? '');
  const [log, setLog] = useState<Submission[]>([]);
  const choice = CHOICES.find((c) => c.key === chosen) ?? (CHOICES[0] as Choice);
  const tasks = useMemo(() => tasksFor(choice.preset, choice.layout, choice.form.size ?? 4), [choice]);
  const onSubmitted = useCallback((submission: Submission) => setLog((all) => [submission, ...all].slice(0, 6)), []);

  return (
    <div data-theme="dark" data-skin="room" className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink lg:flex-row">
      {/* A phone gets the desk the whole height: the list of forms becomes one select. */}
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2 lg:hidden">
        <Brand className="text-sm" />
        <select
          aria-label="Form"
          value={chosen}
          onChange={(event) => {
            setChosen(event.target.value);
            setLog([]);
          }}
          className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2 font-mono text-[0.8125rem] text-ink"
        >
          {CHOICES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <aside className="hidden shrink-0 flex-col gap-4 overflow-y-auto border-r border-line p-4 lg:flex lg:w-64">
        <Brand className="text-sm" />
        <nav aria-label="Forms" className="flex flex-col gap-1">
          {CHOICES.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={item.key === chosen ? 'true' : undefined}
              onClick={() => {
                setChosen(item.key);
                setLog([]);
              }}
              className={cn('h-8 rounded-md px-2.5 text-left font-mono text-[0.75rem] whitespace-nowrap transition-colors duration-100', item.key === chosen ? 'bg-mark font-medium text-on-mark' : 'text-muted hover:bg-fill hover:text-ink')}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <dl className="flex flex-col gap-1 border-t border-line pt-3 text-[0.75rem]">
          <div className="flex justify-between gap-2">
            <dt className="text-muted">estimate</dt>
            <dd className="font-mono">{estimateSeconds(choice.form)} s</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">keys per task</dt>
            <dd className="font-mono">{keysPerTask(choice.form)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">warnings</dt>
            <dd className="font-mono">{formWarnings(choice.form).join(', ') || '-'}</dd>
          </div>
        </dl>
        <section aria-label="Submissions" className="flex flex-col gap-1.5 border-t border-line pt-3 font-mono text-[0.6875rem] text-muted">
          <span className="flex items-center gap-1.5 text-[0.75rem]">
            would write · <Kbd>U</Kbd> undo
          </span>
          {log.map((entry, index) => (
            <span key={`${entry.taskId}-${index}`} className={cn('break-all', index === 0 && 'text-ink')}>
              {entry.taskId} [{entry.presented}] {JSON.stringify(entry.answers)}
            </span>
          ))}
        </section>
      </aside>
      <main className="min-h-0 min-w-0 flex-1">
        <Desk key={choice.key} form={choice.form} tasks={tasks} labels={labels} mode="preview" onSubmitted={onSubmitted} />
      </main>
    </div>
  );
}
