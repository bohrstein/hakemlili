'use client';

import Image from 'next/image';
import { useState, type ReactNode } from 'react';
import { formatMoney, formatNumber, formatPercent } from '@hakemli/core';
import {
  Brand,
  BrandMark,
  Button,
  COLORS,
  CodeBlock,
  Dialog,
  EmptyState,
  Field,
  FrameStrip,
  Input,
  Kbd,
  Progress,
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
  type Theme,
} from '@hakemli/ui';
import contactSheet from '../../../public/brand/contact-sheet.jpg';

type ThemeChoice = 'system' | Theme;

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
  good: 'bg-good',
  bad: 'bg-bad',
};

const USE: Record<ColorToken, string> = {
  canvas: 'The page',
  surface: 'Sheets: tables, fields, dialogs',
  fill: 'Hover, key caps, tracks, skeletons',
  line: 'Hairlines between things',
  'line-strong': 'The outline of a control (3:1)',
  ink: 'Text',
  muted: 'Secondary text',
  dim: 'Placeholders, never text one must read',
  mark: 'Where you are, what you chose',
  'on-mark': 'Text on the marker',
  primary: 'The committed action',
  'on-primary': 'Text on the action',
  good: 'A positive answer, success',
  bad: 'A negative answer, failure',
};

const STUDIES = [
  { name: 'Video kalite karşılaştırması', form: 'A/B', audience: 'İç ekip', done: 1840, total: 2500, state: 'Yayında' },
  { name: 'Portre gerçekçiliği', form: 'Puanlama 1-5', audience: 'Panel', done: 2500, total: 2500, state: 'Tamamlandı' },
  { name: 'Ses doğallığı', form: 'Referansa göre', audience: 'Panel', done: 312, total: 1200, state: 'Yayında' },
  { name: 'Altyazı doğruluğu', form: 'Kontrol listesi', audience: 'İç ekip', done: 0, total: 800, state: 'Taslak' },
];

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

function Swatches({ theme }: { theme: Theme }) {
  return (
    <div data-theme={theme} className="rounded-xl border border-line bg-canvas p-4">
      <p className="mb-3 font-mono text-[0.6875rem] text-muted">{theme === 'light' ? 'paper' : 'room'}</p>
      <ul className="flex flex-col gap-2.5">
        {(Object.keys(COLORS) as ColorToken[]).map((name) => (
          <li key={name} className="flex items-center gap-3">
            <span aria-hidden className={cn('size-8 shrink-0 rounded-lg border border-line', SWATCH[name])} />
            <span className="flex min-w-0 flex-col">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm text-ink">{name}</span>
                <span className="font-mono text-[0.6875rem] text-muted">{COLORS[name][theme]}</span>
                <span className="font-mono text-[0.6875rem] text-dim">{contrastRatio(COLORS[name][theme], COLORS.canvas[theme]).toFixed(1)}</span>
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

/** One desk task, as the reviewer will see it: always the room, whatever theme the page is in. */
function DeskSample() {
  const [chosen, setChosen] = useState('←');
  return (
    <div data-theme="dark" className="overflow-hidden rounded-2xl border border-line bg-canvas">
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
                  on ? 'border-mark bg-mark text-on-mark' : 'border-line-strong text-ink hover:bg-fill',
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
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('results');
  const [breakdown, setBreakdown] = useState('style');
  const [preset, setPreset] = useState<string | null>('ab_tie');

  return (
    <div data-theme={theme === 'system' ? undefined : theme} className="min-h-dvh bg-canvas">
      <ToastProvider label="Notifications" dismissLabel="Dismiss">
        <header className="sticky top-0 z-10 border-b border-line bg-canvas/90 backdrop-blur-sm">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
            <Brand />
            <Segmented
              label="Theme"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Paper' },
                { value: 'dark', label: 'Room' },
              ]}
            />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-col gap-14 px-4 pt-12 pb-24 sm:px-8">
          <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="flex flex-col gap-4">
              <h1 className="type-title text-ink">Ink and mark</h1>
              <p className="max-w-[58ch] text-base text-muted">
                Cool paper, near-black ink, and one highlighter yellow. Yellow says only two things: where you are and what you chose. Actions are ink.
                Green and red mean an outcome. The desk is always the room, so the media being judged is the only colour on screen.
              </p>
              <p className="flex flex-wrap items-center gap-3 text-[0.8125rem] text-muted">
                <FrameStrip marked={[1, 3]} />
                Development only. Rules: docs/engineering/conventions.md
              </p>
            </div>
            <div className="relative aspect-[5/4] overflow-hidden rounded-2xl bg-fill">
              <Image src={contactSheet} alt="" fill priority sizes="(min-width: 1024px) 22rem, 100vw" className="object-cover object-[50%_35%]" />
            </div>
          </div>

          <Section title="The mark" rule="A pair of frames, one chosen. The same two squares are the tab icon.">
            <div className="flex flex-wrap items-center gap-x-12 gap-y-6">
              <Brand className="text-3xl" />
              <BrandMark className="text-5xl" />
              <div data-theme="dark" className="rounded-xl bg-canvas px-6 py-4">
                <Brand className="text-xl" />
              </div>
            </div>
          </Section>

          <Section title="Colour" rule="Fourteen tokens in two themes and nothing else. The number is contrast against the page.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Swatches theme="light" />
              <Swatches theme="dark" />
            </div>
          </Section>

          <Section title="Type" rule="Bricolage Grotesque for titles and large figures, Geist for the interface, Geist Mono for numbers and keys.">
            <div className="flex flex-col gap-6">
              <p className="type-title text-ink">Çalışmalar: ğ ü ş i ö ç, Ğ Ü Ş İ Ö Ç, ı I</p>
              <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
                <p className="type-numeral text-7xl text-ink sm:text-8xl">{formatPercent(0.612, 'tr', 1)}</p>
                <div className="flex flex-col gap-1 pb-1">
                  <p className="type-heading text-ink">model-a tercih edildi</p>
                  <p className="font-mono text-[0.8125rem] text-muted">±2,7 puan · {formatNumber(1840, 'tr')} yanıt · %95 güven</p>
                </div>
              </div>
              <div className="flex max-w-[62ch] flex-col gap-2">
                <p className="text-base text-ink">Bir çalışma; bir dilim, bir form ve bir kitlenin birlikte yayınlanmasıdır.</p>
                <p className="text-sm text-muted">İkincil metin muted ile yazılır ve her yüzeyde okunur. Gövde metni 14 px, okuma metni 16 px.</p>
                <p className="font-mono text-[0.8125rem] text-muted tabular-nums">
                  {formatNumber(12500, 'tr')} · {formatMoney(937500, 'TRY', 'tr')} · {formatMoney(9900, 'USD', 'en')}
                </p>
              </div>
            </div>
          </Section>

          <Section title="Keys and buttons" rule="Every action has a key, shown on the control. One primary action per view; it is ink, never yellow.">
            <div className="flex flex-col gap-5">
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>Space</Kbd> <Kbd>Enter</Kbd> <Kbd>Esc</Kbd> <Kbd>←</Kbd> <Kbd>→</Kbd>
                <span className="ml-2">Press Tab: an ink ring with the marker inside it, the same everywhere.</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" kbd="N">
                  Yeni çalışma
                </Button>
                <Button kbd="S">Taslağı kaydet</Button>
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

          <Section title="Fields" rule="A label above, the error then the hint below. The outline is strong enough to find the field without its label.">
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

          <Section title="Tiles" rule="One choice among things that each need a line. The chosen tile is filled with the marker: what you chose. Arrow keys move it.">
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

          <Section title="Tabs, table, progress" rule="The marker sits under the tab you are on and fills what is done. Numbers are mono and right-aligned.">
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
                    <TR key={study.name} current={index === 0}>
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
                          {study.state}
                          {index === 0 && <Kbd>Enter</Kbd>}
                        </span>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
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
