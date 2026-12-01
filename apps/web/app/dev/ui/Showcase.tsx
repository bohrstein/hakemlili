'use client';

import Image from 'next/image';
import { useState, type ReactNode } from 'react';
import { formatMoney, formatNumber, formatPercent } from '@hakemli/core';
import {
  Badge,
  Status,
  Brand,
  BrandMark,
  Button,
  COLORS,
  Card,
  DATA_COLORS,
  DataSquare,
  CodeBlock,
  Dialog,
  EmptyState,
  Field,
  FrameStrip,
  Input,
  Kbd,
  Progress,
  SKINS,
  SectionTitle,
  Segmented,
  Select,
  Skeleton,
  SkeletonText,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Tab,
  TabList,
  TabPanel,
  Table,
  Tabs,
  Textarea,
  Tiles,
  ToastProvider,
  cn,
  contrastRatio,
  useToast,
  type ColorToken,
  type Skin,
  type Theme,
} from '@hakemli/ui';
import contactSheet from '../../../public/brand/contact-sheet.jpg';

type ThemeChoice = 'system' | Theme;
type SkinChoice = 'paper' | 'console';

// Written out so Tailwind sees each class name.
const SWATCH: Record<ColorToken, string> = {
  canvas: 'bg-canvas',
  surface: 'bg-surface',
  fill: 'bg-fill',
  line: 'bg-line',
  'line-strong': 'bg-line-strong',
  ink: 'bg-ink',
  muted: 'bg-muted',
  dim: 'bg-dim',
  mark: 'bg-mark',
  'on-mark': 'bg-on-mark',
  primary: 'bg-primary',
  'on-primary': 'bg-on-primary',
  brand: 'bg-brand',
  'on-brand': 'bg-on-brand',
  accent: 'bg-accent',
  good: 'bg-good',
  bad: 'bg-bad',
  warn: 'bg-warn',
  info: 'bg-info',
  'data-1': 'bg-data-1',
  'data-2': 'bg-data-2',
  'data-3': 'bg-data-3',
  'data-4': 'bg-data-4',
  'data-5': 'bg-data-5',
  'data-6': 'bg-data-6',
  'on-data': 'bg-on-data',
  chrome: 'bg-chrome',
  select: 'bg-select',
  wash: 'bg-wash',
  nav: 'bg-nav',
};

const USE: Record<ColorToken, string> = {
  canvas: 'The page',
  surface: 'Sheets: tables, fields, dialogs',
  fill: 'Hover, key caps, tracks, skeletons',
  line: 'Hairlines between things',
  'line-strong': 'A field under the pointer; dashed outlines (3:1)',
  ink: 'Text',
  muted: 'Secondary text',
  dim: 'Placeholders, never text one must read',
  mark: 'What you chose; one promoted action',
  'on-mark': 'Text on the marker',
  primary: 'The committed action; where you are',
  'on-primary': 'Text on the action',
  brand: 'The logo\'s pill',
  'on-brand': 'The logo\'s letters and mark',
  accent: 'A label that is news: an update, a note (purple in the console)',
  good: 'The state of a thing: a positive answer, healthy, done',
  bad: 'The state of a thing: a negative answer, failure, needs a fix',
  warn: 'The state of a thing: paused, needs attention',
  info: 'The state of a thing: in progress, pending',
  'data-1': 'Series 1; the marker',
  'data-2': 'Series 2',
  'data-3': 'Series 3',
  'data-4': 'Series 4; the new badge',
  'data-5': 'Series 5',
  'data-6': 'Series 6',
  'on-data': 'Text on a light data colour',
  chrome: 'The sidebar (console skin)',
  select: 'The selected nav row (console skin)',
  wash: 'Hover on nav rows (console skin)',
  nav: 'Links and the active nav (console skin)',
};

const STUDIES = [
  { name: 'Video kalite karşılaştırması', form: 'A/B', audience: 'İç ekip', done: 1840, total: 2500, state: 'Yayında' },
  { name: 'Portre gerçekçiliği', form: 'Puanlama 1-5', audience: 'Panel', done: 2500, total: 2500, state: 'Tamamlandı' },
  { name: 'Ses doğallığı', form: 'Referansa göre', audience: 'Panel', done: 312, total: 1200, state: 'Yayında' },
  { name: 'Altyazı doğruluğu', form: 'Kontrol listesi', audience: 'İç ekip', done: 0, total: 800, state: 'Taslak' },
  { name: 'Arka plan temizliği', form: 'A/B', audience: 'Panel', done: 120, total: 900, state: 'Durduruldu' },
  { name: 'Mekan tutarlılığı', form: 'Puanlama 1-5', audience: 'Panel', done: 40, total: 600, state: 'Hata' },
];

const STATE_TONE: Record<string, 'good' | 'info' | 'warn' | 'bad' | 'neutral'> = { Yayında: 'good', Tamamlandı: 'neutral', Durduruldu: 'warn', Hata: 'bad', Taslak: 'neutral' };

const ANSWERS = [
  { key: '←', label: 'A daha iyi' },
  { key: '→', label: 'B daha iyi' },
  { key: '↓', label: 'Berabere' },
  { key: '↑', label: 'İkisi de kötü' },
];

function Section({ title, rule, children }: { title: string; rule: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-line pt-10 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-2">
        <h2 className="type-heading text-ink">{title}</h2>
        <p className="text-[0.8125rem] text-muted">{rule}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

const LOOK_NAME = { default: { light: 'paper', dark: 'room' }, console: { light: 'day', dark: 'night' } } as const;

function Swatches({ theme, skin }: { theme: Theme; skin: Skin }) {
  const colors = SKINS[skin];
  return (
    <div data-theme={theme} data-skin={skin === 'console' ? 'console' : 'room'} className="rounded-lg border border-line bg-canvas p-4">
      <p className="mb-3 font-mono text-[0.6875rem] text-muted">{LOOK_NAME[skin][theme]}</p>
      <ul className="flex flex-col gap-2.5">
        {(Object.keys(colors) as ColorToken[]).map((name) => (
          <li key={name} className="flex items-center gap-3">
            <span aria-hidden className={cn('size-8 shrink-0 rounded-md border border-line', SWATCH[name])} />
            <span className="flex min-w-0 flex-col">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm text-ink">{name}</span>
                <span className="font-mono text-[0.6875rem] text-muted">{colors[name][theme]}</span>
                <span className="font-mono text-[0.6875rem] text-dim">{contrastRatio(colors[name][theme], colors.canvas[theme]).toFixed(1)}</span>
              </span>
              <span className="text-[0.8125rem] text-muted">{USE[name]}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Toasts() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => toast.show({ title: 'Kopyalandı', description: 'Paylaşım linki panoda.' })}>Notice</Button>
      <Button onClick={() => toast.show({ title: 'Çalışma yayınlandı', tone: 'good' })}>Success</Button>
      <Button onClick={() => toast.show({ title: 'Kaydedilemedi', description: 'Bağlantıyı kontrol edip tekrar deneyin.', tone: 'bad' })}>Failure (stays)</Button>
    </div>
  );
}

/** The theme's rules, in a sentence each. The numbers are read from the tokens, so the page cannot drift from them. */
function Principles() {
  const ink = (theme: Theme) => contrastRatio(COLORS.ink[theme], COLORS.canvas[theme]).toFixed(1);
  const rules = [
    { title: 'Black and white', body: `White paper and black ink (${ink('light')}:1), with hairline borders and no shadows on sheets. The interface has no colour of its own.` },
    { title: 'Colour is data', body: 'Six data colours paint the series of a chart and the square before a section title. They never carry meaning alone.' },
    { title: 'One violet', body: 'The marker shows what you chose: an answer, a tile, a selection. A page may also promote one action in it.' },
    { title: 'Serif titles', body: 'Titles are a serif at its regular weight; the interface is a grotesque at 14 px; numbers in tables are mono.' },
    { title: 'Pills and sheets', body: 'Navigation and view switches are pills on a grey track; tabs lift a white sheet; cards and fields have 8 px corners.' },
    { title: 'The room', body: 'The desk is always dark, so the media being judged is the only colour on screen. A person may pick their own theme.' },
  ];
  return (
    <ul className="grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-2">
      {rules.map((rule, index) => (
        <li key={rule.title} className="flex flex-col gap-1.5">
          <span className="flex items-center gap-2 text-sm font-medium text-ink">
            <DataSquare color={DATA_COLORS[index % DATA_COLORS.length]} />
            {rule.title}
          </span>
          <span className="max-w-[46ch] text-[0.8125rem] text-muted">{rule.body}</span>
        </li>
      ))}
    </ul>
  );
}

/** A results card the way the theme draws one: a title after its square, a figure, and bars in the data colours. */
function ChartSample() {
  const bars = [
    { name: 'model-a', value: 0.612 },
    { name: 'model-b', value: 0.274 },
    { name: 'Berabere', value: 0.081 },
    { name: 'İkisi de kötü', value: 0.033 },
  ];
  const fills = ['bg-data-1', 'bg-data-3', 'bg-data-2', 'bg-data-4'];
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card as="section" className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <SectionTitle level={3} color="data-1">
            Tercih
          </SectionTitle>
          <p className="text-[0.8125rem] text-muted">Hangisi isteme daha uygun? Yüksek olan daha iyi</p>
        </div>
        <ul className="flex flex-col gap-3">
          {bars.map((bar, index) => (
            <li key={bar.name} className="grid grid-cols-[7rem_minmax(0,1fr)_3.5rem] items-center gap-3 text-[0.8125rem]">
              <span className="truncate text-ink">{bar.name}</span>
              <span className="h-5 bg-fill">
                <span className={cn('block h-full', fills[index])} style={{ width: `${bar.value * 100}%` }} />
              </span>
              <span className="text-right font-mono text-ink tabular-nums">{formatPercent(bar.value, 'tr', 1)}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="type-heading text-ink">Değişiklikler</h3>
          <Badge tone="new">Yeni</Badge>
        </div>
        <ul className="flex flex-col gap-3.5">
          {[
            { kind: 'Güncelleme', title: 'Görünümü dondurmak artık ajan anahtarlarıyla da çalışıyor' },
            { kind: 'Yeni çalışma', title: 'Ses doğallığı · referansa göre çoklu puan' },
            { kind: 'Rapor', title: 'Kasım video çıktıları paylaşıldı' },
          ].map((entry) => (
            <li key={entry.title} className="flex flex-col gap-0.5">
              <span className="text-xs text-accent">{entry.kind}</span>
              <span className="text-sm text-ink">{entry.title}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** A console page in small: what every new screen starts from. */
function PageSample() {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-canvas">
      <div className="flex h-14 items-center gap-5 px-5">
        <Brand className="text-base" />
        <span className="inline-flex items-center gap-0.5 rounded-full bg-line/60 p-1 text-sm">
          <span className="rounded-full px-3 py-1 text-ink">Veri</span>
          <span className="rounded-full bg-primary px-3 py-1 text-on-primary">Çalışmalar</span>
          <span className="rounded-full px-3 py-1 text-ink">Raporlar</span>
        </span>
      </div>
      <div className="flex flex-col gap-8 p-5 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex flex-col gap-2">
            <p className="type-title text-ink">Çalışmalar</p>
            <p className="max-w-[60ch] text-base text-muted">Bir dilim, bir form ve bir kitle birlikte yayınlanır.</p>
          </div>
          <Button variant="primary" kbd="N">
            Yeni çalışma
          </Button>
        </div>
        <Table label="Example page content">
          <THead>
            <TR>
              <TH>Çalışma</TH>
              <TH>Form</TH>
              <TH numeric>Görev</TH>
              <TH>Durum</TH>
            </TR>
          </THead>
          <TBody>
            {STUDIES.slice(0, 3).map((study) => (
              <TR key={study.name}>
                <TD className="font-medium">{study.name}</TD>
                <TD className="text-muted">{study.form}</TD>
                <TD numeric>{formatNumber(study.total, 'tr')}</TD>
                <TD>{study.state}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <p className="max-w-[65ch] text-[0.8125rem] text-muted">
          Blocks are 2 to 3 rem apart, a title and its line half a rem. One primary action per page, at the top right, in ink. Anything that is a list
          goes on a sheet; anything that explains goes straight on the page.
        </p>
      </div>
    </div>
  );
}

/** One desk task, as the reviewer will see it: always the room, whatever theme the page is in. */
function DeskSample() {
  const [chosen, setChosen] = useState('←');
  return (
    <div data-theme="dark" data-skin="room" className="overflow-hidden rounded-lg border border-line bg-canvas">
      <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3">
        <Brand className="text-sm" />
        <div className="flex w-40 flex-col items-center gap-1.5">
          <span className="font-mono text-[0.8125rem] text-muted">
            <span className="text-ink">37</span> / 100
          </span>
          <Progress value={37} max={100} label="Task progress" className="h-1" />
        </div>
        <span className="flex items-center gap-2 text-[0.8125rem] text-muted">
          <Kbd>?</Kbd> Kısayollar
        </span>
      </div>
      <div className="flex flex-col gap-5 p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(['A', 'B'] as const).map((side) => (
            <figure key={side} className="flex flex-col gap-2">
              <figcaption className="font-mono text-[0.8125rem] text-muted">{side}</figcaption>
              <div className="relative aspect-video overflow-hidden rounded-xl bg-fill">
                <Image src={contactSheet} alt="" fill sizes="(min-width: 640px) 30vw, 90vw" className={cn('object-cover', side === 'A' ? 'object-[30%_20%]' : 'object-[70%_60%]')} />
              </div>
            </figure>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 sm:items-center sm:text-center">
          <p className="text-[0.8125rem] text-muted">İstem: Işıklı masada işaretlenmiş bir kontakt baskı</p>
          <p className="type-heading text-ink">Hangisi isteme daha uygun?</p>
        </div>
        <div role="radiogroup" aria-label="Answer" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {ANSWERS.map((answer) => {
            const on = chosen === answer.key;
            return (
              <button
                key={answer.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChosen(answer.key)}
                className={cn(
                  'flex h-12 items-center gap-3 rounded-lg border px-3 text-sm font-medium transition-[background-color,border-color,color,translate] duration-100 active:translate-y-px',
                  on ? 'border-mark bg-mark text-on-mark' : 'border-line text-ink hover:border-line-strong hover:bg-fill',
                )}
              >
                <Kbd>{answer.key}</Kbd>
                <span className="flex-1 text-center">{answer.label}</span>
              </button>
            );
          })}
        </div>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.8125rem] text-muted sm:justify-center">
          <span className="flex items-center gap-1.5">
            <Kbd>Space</Kbd> Oynat
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>R</Kbd> Baştan
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>U</Kbd> Geri al
          </span>
        </p>
      </div>
    </div>
  );
}

export function Showcase() {
  const [theme, setTheme] = useState<ThemeChoice>('system');
  const [skin, setSkin] = useState<SkinChoice>('paper');
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('results');
  const [breakdown, setBreakdown] = useState('style');
  const [preset, setPreset] = useState<string | null>('ab_tie');

  return (
    <div data-theme={theme === 'system' ? undefined : theme} data-skin={skin === 'console' ? 'console' : undefined} className="min-h-dvh bg-canvas">
      <ToastProvider label="Notifications" dismissLabel="Dismiss">
        <header className="sticky top-0 z-10 bg-canvas/90 backdrop-blur-sm">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
            <Brand />
            <Segmented
              label="Skin"
              value={skin}
              onChange={setSkin}
              options={[
                { value: 'paper', label: 'Paper / room' },
                { value: 'console', label: 'Console' },
              ]}
            />
            <Segmented
              label="Theme"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-col gap-14 px-4 pt-12 pb-24 sm:px-8">
          <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="flex flex-col gap-4">
              <h1 className="text-[clamp(2.75rem,2rem+3vw,4.5rem)] leading-[1.02] font-normal tracking-[-0.02em] text-balance text-ink font-serif">The analysis theme</h1>
              <p className="max-w-[54ch] text-lg text-ink">
                White paper, black ink and hairlines, so the data carries the colour. One violet marks what you chose; titles are a serif. The desk is
                always the room.
              </p>
              <p className="flex flex-wrap items-center gap-3 text-[0.8125rem] text-muted">
                <FrameStrip marked={[1, 3]} />
                Development only. Rules: docs/engineering/conventions.md
              </p>
            </div>
            <div className="relative aspect-[5/4] overflow-hidden rounded-lg bg-fill">
              <Image src={contactSheet} alt="" fill priority sizes="(min-width: 1024px) 22rem, 100vw" className="object-cover object-[50%_35%]" />
            </div>
          </div>

          <Section title="The logo" rule="Three frames and the name in a high-contrast serif, on a pill: black on paper, a quiet grey in the room. The mark alone is the tab icon.">
            <div className="flex flex-wrap items-center gap-x-12 gap-y-6">
              <Brand className="text-3xl" />
              <Brand />
              <BrandMark className="text-5xl" />
              <div data-theme="dark" data-skin="room" className="rounded-lg bg-canvas px-6 py-5">
                <Brand className="text-xl" />
              </div>
            </div>
          </Section>

          <Section title="Colour" rule="Thirty tokens in four looks (paper and room; day and night in the console skin) and nothing else: the interface, the logo, the outcomes and six data colours. The number is contrast against the page.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Swatches theme="light" skin="default" />
              <Swatches theme="dark" skin="default" />
              <Swatches theme="light" skin="console" />
              <Swatches theme="dark" skin="console" />
            </div>
          </Section>

          <Section title="Principles" rule="The theme in six sentences. Each is a rule a test or the theme holds, not a taste.">
            <Principles />
          </Section>

          <Section title="Cards, titles, badges" rule="A card is a hairline and 8 px corners. A section title is a serif after its square; in a chart's title the square is the series colour. A badge is a square word in capitals.">
            <div className="flex flex-col gap-6">
              <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                <SectionTitle size="title">Zeka</SectionTitle>
                <SectionTitle color="data-2">Görev başına süre</SectionTitle>
                <SectionTitle color="data-3">Görev başına maliyet</SectionTitle>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="new">Yeni</Badge>
                <Badge>Taslak</Badge>
                <Badge tone="mark">Seçili</Badge>
                <Badge tone="good">Tamamlandı</Badge>
                <Badge tone="bad">Başarısız</Badge>
                <Badge tone="warn">Durduruldu</Badge>
                <Badge tone="info">Sürüyor</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Status tone="good">Yayında</Status>
                <Status tone="info">Sürüyor</Status>
                <Status tone="warn">Durduruldu</Status>
                <Status tone="bad">Hata</Status>
                <Status>Taslak</Status>
              </div>
              <ChartSample />
            </div>
          </Section>

          <Section title="Type" rule="Newsreader for titles, Geist for the interface and large figures, Geist Mono for numbers in tables and keys.">
            <div className="flex flex-col gap-6">
              <p className="type-title text-ink">Çalışmalar: ğ ü ş i ö ç, Ğ Ü Ş İ Ö Ç, ı I</p>
              <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
                <p className="type-numeral text-7xl text-ink sm:text-8xl">{formatPercent(0.612, 'tr', 1)}</p>
                <div className="flex flex-col gap-1 pb-1">
                  <p className="type-heading text-ink">model-a daha çok seçildi</p>
                  <p className="font-mono text-[0.8125rem] text-muted">±2,7 puan hata payı · {formatNumber(1840, 'tr')} cevap</p>
                </div>
              </div>
              <div className="flex max-w-[62ch] flex-col gap-2">
                <p className="text-base text-ink">Bir çalışma; bir dilim, bir form ve bir kitlenin birlikte yayınlanmasıdır.</p>
                <p className="text-sm text-muted">İkincil metin muted ile yazılır ve her yüzeyde okunur. Arayüz metni 14 px, okuma metni 16 px.</p>
                <p className="font-mono text-[0.8125rem] text-muted tabular-nums">
                  {formatNumber(12500, 'tr')} · {formatMoney(937500, 'TRY', 'tr')} · {formatMoney(9900, 'USD', 'en')}
                </p>
              </div>
            </div>
          </Section>

          <Section title="Keys and buttons" rule="Every action has a key, shown on the control. One primary action per view, in ink; violet for the one action a page promotes; white and grey for the rest.">
            <div className="flex flex-col gap-5">
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>Space</Kbd> <Kbd>Enter</Kbd> <Kbd>Esc</Kbd> <Kbd>←</Kbd> <Kbd>→</Kbd>
                <span className="ml-2">Press Tab: a 2 px ink ring outside the control, the same everywhere.</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" kbd="N">
                  Yeni çalışma
                </Button>
                <Button variant="accent">Raporu aç</Button>
                <Button kbd="S">Taslağı kaydet</Button>
                <Button variant="soft">Ağırlık: Tümü</Button>
                <Button variant="ghost">Vazgeç</Button>
                <Button variant="danger">Linki iptal et</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm">
                  Yayınla
                </Button>
                <Button size="sm">Kaydet</Button>
                <Button variant="ghost" size="sm">
                  Vazgeç
                </Button>
                <Button variant="danger" size="sm">
                  Sil
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  loading={busy}
                  onClick={() => {
                    setBusy(true);
                    window.setTimeout(() => setBusy(false), 1500);
                  }}
                >
                  Press to load
                </Button>
                <Button loading>Kaydediliyor</Button>
                <Button disabled>Disabled</Button>
                <Button variant="primary" disabled>
                  Disabled
                </Button>
              </div>
            </div>
          </Section>

          <Section title="Fields" rule="A label above, the error then the hint below. A white field with a hairline that darkens under the pointer.">
            <div className="grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-2">
              <Field label="E-posta" hint="Davet edildiğiniz adres.">
                <Input type="email" placeholder="ad@sirket.com" />
              </Field>
              <Field label="E-posta" error="Bu adres davetli değil.">
                <Input type="email" defaultValue="ayse@karacamedya.com" />
              </Field>
              <Field label="Rol">
                <Select defaultValue="editor">
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </Select>
              </Field>
              <Field label="Form" hint="Yayınlanmış bir çalışmada değiştirilemez.">
                <Input disabled defaultValue="A/B, beraberlik ile" />
              </Field>
              <Field label="Soru" className="sm:col-span-2">
                <Textarea defaultValue="Hangisi isteme daha uygun?" />
              </Field>
            </div>
          </Section>

          <Section title="Tiles" rule="One choice among things that each need a line. The chosen tile is ringed in the marker and tinted with it: what you chose. Arrow keys move it.">
            <Tiles
              label="Form"
              value={preset}
              onChange={setPreset}
              className="lg:grid-cols-4"
              options={[
                { value: 'ab_tie', label: 'A/B', hint: 'Eşit ve ikisi de kötü ile', note: 'Öneri' },
                { value: 'rating', label: 'Puanlama', hint: '1-5 arası bir puan' },
                { value: 'tags', label: 'Etiketler', hint: 'Dikkat çekenleri işaretle' },
                { value: 'panel', label: 'Panel', hint: 'Faz 1b', disabled: true },
              ]}
            />
          </Section>

          <Section title="Tabs, table, progress" rule="Tabs lift a white sheet off a grey track; a view switch is a black pill. The marker fills what is done. Headers sit on grey; numbers are mono and right-aligned.">
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Tabs value={tab} onValueChange={setTab}>
                  <TabList label="Example sections">
                    <Tab value="progress">İlerleme</Tab>
                    <Tab value="results">Sonuçlar</Tab>
                    <Tab value="quality">Kalite</Tab>
                    <Tab value="answers">Yanıtlar</Tab>
                    <Tab value="off" disabled>
                      Ayarlar
                    </Tab>
                  </TabList>
                  <TabPanel value="progress" className="sr-only">
                    İlerleme
                  </TabPanel>
                  <TabPanel value="results" className="sr-only">
                    Sonuçlar
                  </TabPanel>
                  <TabPanel value="quality" className="sr-only">
                    Kalite
                  </TabPanel>
                  <TabPanel value="answers" className="sr-only">
                    Yanıtlar
                  </TabPanel>
                </Tabs>
                <Segmented
                  label="Breakdown"
                  value={breakdown}
                  onChange={setBreakdown}
                  options={[
                    { value: 'style', label: 'Stil' },
                    { value: 'length', label: 'Süre' },
                    { value: 'family', label: 'Aile' },
                  ]}
                />
              </div>
              <Table label="Example studies">
                <THead>
                  <TR>
                    <TH>Çalışma</TH>
                    <TH>Form</TH>
                    <TH>Kitle</TH>
                    <TH>İlerleme</TH>
                    <TH>Durum</TH>
                  </TR>
                </THead>
                <TBody>
                  {STUDIES.map((study, index) => (
                    <TR key={study.name} current={index === 0} tone={study.state === 'Hata' ? 'bad' : undefined}>
                      <TD className="font-medium">{study.name}</TD>
                      <TD className="text-muted">{study.form}</TD>
                      <TD className="text-muted">{study.audience}</TD>
                      <TD>
                        <span className="flex items-center gap-3">
                          <Progress value={study.done} max={study.total} label={study.name} className="w-28" />
                          <span className="font-mono text-[0.8125rem] text-muted tabular-nums">
                            {formatNumber(study.done, 'tr')} / {formatNumber(study.total, 'tr')}
                          </span>
                        </span>
                      </TD>
                      <TD>
                        <span className="flex items-center justify-between gap-3">
                          <Status tone={STATE_TONE[study.state]}>{study.state}</Status>
                          {index === 0 && <Kbd>Enter</Kbd>}
                        </span>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          </Section>

          <Section title="A page" rule="The skeleton of a console page: a title that says where you are, one line of what it is, one primary action, then the content on a sheet.">
            <PageSample />
          </Section>

          <Section title="Code" rule="A command to copy, as it will be pasted. Long lines scroll; the button sits beside the code, never over it.">
            <CodeBlock
              code={'aws s3api put-bucket-cors --bucket example-bucket --region eu-central-1 --cors-configuration file://hakemli-cors.json'}
              label="Example command"
              copyLabel="Copy"
            />
          </Section>

          <Section title="Dialog and toast" rule="The browser's own dialog: focus stays inside, Esc and a click outside close it. Three toasts at most; a failure stays.">
            <div className="flex flex-col gap-4">
              <div>
                <Button onClick={() => setDialog(true)}>Open dialog</Button>
              </div>
              <Toasts />
            </div>
            <Dialog
              open={dialog}
              onClose={() => setDialog(false)}
              title="Üye davet et"
              description="Davet bu adrese yazılır; kişi giriş yaptığında şirkete katılır."
              closeLabel="Close"
              footer={
                <>
                  <Button variant="ghost" onClick={() => setDialog(false)}>
                    Vazgeç
                  </Button>
                  <Button variant="primary" kbd="Enter" onClick={() => setDialog(false)}>
                    Davet et
                  </Button>
                </>
              }
            >
              <div className="flex flex-col gap-5">
                <Field label="E-posta">
                  <Input type="email" placeholder="ad@sirket.com" autoFocus />
                </Field>
                <Field label="Rol">
                  <Select defaultValue="viewer">
                    <option value="admin">Admin</option>
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </Select>
                </Field>
              </div>
            </Dialog>
          </Section>

          <Section title="Empty and loading" rule="An empty strip of frames stands where the content will be. A page that is loading shows its own shape, not a spinner.">
            <div className="grid grid-cols-1 gap-10 md:grid-cols-2">
              <EmptyState
                title="Henüz çalışma yok"
                body="Bir veri setinden dilim seçin, bir form ve kitle belirleyin. Çalışma yayınlandığında burada görünür."
                action={
                  <Button variant="primary" kbd="N">
                    Yeni çalışma
                  </Button>
                }
              />
              <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading example">
                <Skeleton className="h-7 w-48" />
                <SkeletonText lines={3} />
                <div className="flex flex-col gap-2 pt-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-2/3" />
                </div>
              </div>
            </div>
          </Section>

          <Section title="The room" rule="One desk task. The desk carries data-theme=&quot;dark&quot; on its own root, so it is the room inside a paper console too.">
            <DeskSample />
          </Section>
        </main>
      </ToastProvider>
    </div>
  );
}
