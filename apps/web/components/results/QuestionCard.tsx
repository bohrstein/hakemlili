'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  AGREEMENT_MIN_UNITS,
  agreementLevel,
  agreementMetric,
  compare,
  directional,
  endsLines,
  headline,
  isPlainMeasure,
  measuresFor,
  notEnough,
  picksSetItems,
  rankLines,
  scoreLines,
  segments,
  significance,
  spreadKeys,
  spreadName,
  togetherLines,
  type Headline,
  type InsightDimension,
  type InsightMeasure,
  type InsightRow,
  type InsightScalar,
  type Layout,
  type Question,
} from '@hakemli/core';
import { Badge, Button, Skeleton, Table, TBody, TD, TH, THead, TR, cn } from '@hakemli/ui';
import { answerText, entriesToCsv, narrowTo, rowsToCsv, rowsToJson, type ResultsView } from '@/lib/results';
import { Bars } from './Bars';
import { DifferenceBar } from './DifferenceBar';
import { DrillDown, type AnswerPick } from './DrillDown';
import { SplitBar } from './SplitBar';
import { useSegmentWords } from './segmentWords';
import { useInsight } from './useInsight';

type Drill = { filters: ResultsView['filters']; pick: AnswerPick | null };
/** The measures a card is headed by (`measuresFor`'s first): the ones with words for their headline. */
type HeadlineMeasure = 'share' | 'mean' | 'win_rate' | 'frequency' | 'rank' | 'best_worst' | 'scores';

/** Hands the browser a file it made itself: the rows on screen, never a request to the server. */
function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * One question of the form and its answers (docs/product/insights.md, "The page"): the headline figure with its
 * interval and n, one split bar (or the ranking, or a bar per option), and, with a breakdown, a table of the groups
 * with their difference from the whole. Every bar and row opens the answers behind it; the card exports what it shows.
 */
export function QuestionCard({
  study,
  layout,
  variants = [],
  question,
  number,
  view,
  onView,
  dimensionName,
  connectionId,
}: {
  study: string;
  layout: Layout;
  /** A set's compared variants: a pick among them lists every one, also those nobody picked. */
  variants?: readonly string[];
  question: Question;
  number: number;
  view: ResultsView;
  onView: (view: ResultsView) => void;
  dimensionName: (dimension: InsightDimension) => string;
  connectionId: string | null;
}) {
  const t = useTranslations('results');
  const tq = useTranslations('studies.editor.questions');
  const format = useFormatter();
  const [drill, setDrill] = useState<Drill | null>(null);
  const [measure] = measuresFor(question, layout) as [InsightMeasure, ...InsightMeasure[]];
  const base = { study, question: question.key, measure, filters: view.filters };
  const overall = useInsight(base);
  const groups = useInsight(view.by ? { ...base, by: view.by } : null);
  // A scale or a slider shows how its answers spread under the mean.
  const ranged = question.type === 'scale' || question.type === 'slider';
  const spread = useInsight(ranged ? { ...base, measure: 'distribution' } : null);
  // A ranking is also read as the duels of every two variants.
  const duels = useInsight(question.type === 'rank' ? { ...base, measure: 'win_rate' } : null);
  // How much the reviewers agree, where a task was answered twice or more; a multi's labels picked together.
  const metric = agreementMetric(question);
  const agreement = useInsight(metric ? { ...base, measure: 'agreement', metric } : null);
  const together = useInsight(question.type === 'multi' ? { ...base, measure: 'cooccurrence' } : null);

  const row = overall.rows?.[0];
  const top = headline(measure, row);
  const percent = (value: number) => format.number(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const decimal = (value: number) => format.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const signed = (value: number) => format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // A mean and a mean place are plain numbers, a best-worst score a signed one; everything else is a share.
  const shown = (value: number) => (measure === 'best_worst' ? signed(value) : isPlainMeasure(measure) ? decimal(value) : measure === 'list' ? format.number(value) : percent(value));
  const optionName = (key: string): string => {
    if (key === 'draw') return t('draw');
    if (question.type === 'choice' || question.type === 'multi') return question.options.find((option) => option.key === key)?.label ?? key;
    return key;
  };
  const keyName = (key: string | null) => (key === null ? '' : measure === 'win_rate' && key !== 'draw' ? key : optionName(key));
  const open = (filters: ResultsView['filters'], pick: AnswerPick | null = null) => setDrill({ filters, pick });
  // A bar under a mean is a value of a scale or ten values of a slider: named as the bar is.
  const openKey = (key: string, pickMeasure: InsightMeasure = measure, name?: string) =>
    open(view.filters, { measure: pickMeasure, key, name: name ?? (measure === 'mean' && pickMeasure === 'distribution' ? spreadName(question.type, key) : keyName(key)) });

  const exported = view.by ? groups.rows : overall.rows;
  const dimensions = view.by ? [view.by] : [];
  const fileName = (extension: string) => `${question.key}${view.by ? `-${view.by.replace(':', '-')}` : ''}.${extension}`;
  // The byte order mark lets a spreadsheet read Turkish letters as UTF-8.
  const exportCsv = () => exported && download(fileName('csv'), 'text/csv;charset=utf-8', `\uFEFF${measure === 'list' ? entriesToCsv(exported, dimensions) : rowsToCsv(exported, dimensions)}`);
  const exportJson = () => exported && download(fileName('json'), 'application/json', rowsToJson({ study, question: question.key, measure, by: view.by, filters: view.filters }, exported));

  const headingId = `question-${question.key}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6 rounded-lg border border-line bg-surface p-5 sm:p-7">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-baseline gap-2 text-[0.8125rem] text-muted">
            {tq('number', { number })}
            <span className="font-mono text-[0.75rem] text-dim">{question.key}</span>
          </span>
          <h2 id={headingId} className="type-heading break-words text-ink">
            {question.label}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" size="sm" disabled={!row || row.n === 0} onClick={() => open(view.filters)}>
            {t('answers')}
          </Button>
          <Button variant="ghost" size="sm" disabled={!exported} onClick={exportCsv}>
            {t('export.csv')}
          </Button>
          <Button variant="ghost" size="sm" disabled={!exported} onClick={exportJson}>
            {t('export.json')}
          </Button>
        </div>
      </header>

      {overall.loading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-16 w-64" />
          <Skeleton className="h-11" />
        </div>
      ) : overall.failed ? (
        <p role="alert" className="text-sm text-bad">
          {t('error')}
        </p>
      ) : !row || row.n === 0 || !top ? (
        <p className="text-sm text-muted">{t('noAnswers')}</p>
      ) : (
        <>
          <Figure measure={measure} top={top} name={keyName(top.key)} max={ranged ? question.max : null} median={question.type === 'slider' ? (row.median ?? null) : null} shown={shown} />
          <Agreement row={agreement.rows?.[0]} />
          {/* With too few answers for a number, no bar or table of them either: the answers are one click away. */}
          {(measure === 'list' || !notEnough(top.n)) && <Summary
            measure={measure}
            question={question}
            variants={variants}
            row={row}
            raw={overall.raw?.[0]}
            spread={spread.rows?.[0]}
            duels={duels.rows?.[0]}
            percent={percent}
            keyName={keyName}
            onPick={openKey}
            onEntry={() => open(view.filters)}
          />}
          {question.type === 'multi' && !notEnough(top.n) && <Together row={together.rows?.[0]} name={optionName} />}
          {view.by && (
            <Breakdown
              measure={measure}
              by={view.by}
              rows={groups.rows}
              loading={groups.loading}
              failed={groups.failed}
              top={top}
              valueName={measure === 'mean' ? t('table.mean') : measure === 'win_rate' ? t('measure.win_rate', { variant: keyName(top.key) }) : keyName(top.key)}
              // More of an option the form marks bad is worse; so is a place further down a ranking.
              worseUp={measure === 'rank' || ((question.type === 'choice' || question.type === 'multi') && question.options.find((option) => option.key === top.key)?.tone === 'bad')}
              dimensionName={dimensionName}
              shown={shown}
              onNarrow={(group) => onView(narrowTo(view, group))}
              onOpen={(group) => open(narrowTo(view, group).filters)}
            />
          )}
        </>
      )}

      <DrillDown
        open={drill !== null}
        onClose={() => setDrill(null)}
        study={study}
        question={question}
        filters={drill?.filters ?? view.filters}
        pick={drill?.pick ?? null}
        layout={layout}
        connectionId={connectionId}
      />
    </section>
  );
}

/** The headline: one large figure, what it is, and how sure it is (interval, n, the 95% level), or "directional". */
function Figure({ measure, top, name, max, median, shown }: { measure: InsightMeasure; top: Headline; name: string; max: number | null; median: number | null; shown: (value: number) => string }) {
  const t = useTranslations('results');
  const format = useFormatter();
  const half = top.low !== undefined && top.high !== undefined ? (top.high - top.low) / 2 : null;
  const halfText = half === null ? '' : isPlainMeasure(measure) ? format.number(half, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : format.number(half * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const label =
    measure === 'win_rate'
      ? t('measure.win_rate', { variant: name })
      : measure === 'rank' || measure === 'best_worst' || measure === 'scores'
        ? t(`measure.${measure}`, { variant: name })
        : measure === 'mean'
        ? t('measure.mean', { max: max ?? 0 })
        : measure === 'list'
          ? t('measure.list')
          : measure === 'frequency'
            ? t('measure.frequency', { label: name })
            : t('measure.share', { option: name });
  const value = measure === 'list' ? top.n : top.value;
  // Fewer than five answers: no number, only that there is not enough to show one.
  const few = measure !== 'list' && notEnough(top.n);
  const chance = significance(measure, top);
  return (
    <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
      <span className={cn('type-numeral text-[3.5rem] tabular-nums sm:text-[5rem]', few ? 'text-dim' : 'text-ink')}>{few ? '–' : shown(value)}</span>
      <div className="flex min-w-0 flex-col gap-1 pb-1.5">
        <span className="text-xl font-semibold break-words text-ink sm:text-2xl">{label}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          {/* A list's figure is its n already. */}
          {measure !== 'list' && (half !== null && !few ? t(`detail.${(measure === 'distribution' ? 'share' : measure) as HeadlineMeasure}`, { half: halfText, n: top.n }) : t('detail.list', { n: top.n }))}
          {/* A slider's middle answer: with a hundred points, a few far ones pull the mean. */}
          {median !== null && <span>{t('median', { value: format.number(median, { maximumFractionDigits: 1 }) })}</span>}
          {few ? <Tag text={t('notEnough')} note={t('notEnoughNote', { n: top.n })} /> : directional(top.n) && <Directional n={top.n} />}
          {/* A pair's leader whose interval still holds a half: the lead could be chance, and the page says so. */}
          {!few && chance === 'not_significant' && <Tag text={t('notSignificant')} note={t('notSignificantNote')} />}
        </span>
      </div>
    </div>
  );
}

function Tag({ text, note }: { text: string; note: string }) {
  return (
    <span title={note} className="rounded-md border border-line-strong px-1.5 py-0.5 text-[0.75rem] text-ink">
      {text}
      <span className="sr-only">: {note}</span>
    </span>
  );
}

/**
 * How much the reviewers agree (Krippendorff's alpha), under the headline: said only where tasks were answered twice
 * or more, its level only from ten such tasks.
 */
function Agreement({ row }: { row: InsightRow | undefined }) {
  const t = useTranslations('results.agreement');
  const format = useFormatter();
  const found = row?.agreement;
  if (!found || found.units === 0) return null;
  const units = format.number(found.units);
  let text: string;
  if (found.alpha === null) text = t('same', { units });
  else {
    const alpha = format.number(found.alpha, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    text = found.units < AGREEMENT_MIN_UNITS ? t('few', { alpha, units, min: AGREEMENT_MIN_UNITS }) : t('level', { alpha, units, level: t(`levels.${agreementLevel(found.alpha)}`) });
  }
  return (
    <p className="text-sm text-muted" title={t('note')}>
      <span className="font-medium text-ink">{t('title')}</span> {text}
    </p>
  );
}

/** A multi's labels picked together, the most frequent first. */
function Together({ row, name }: { row: InsightRow | undefined; name: (key: string) => string }) {
  const t = useTranslations('results');
  const format = useFormatter();
  const lines = togetherLines(row);
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[0.8125rem] text-muted">{t('together')}</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {lines.map((line) => (
          <li key={`${line.a}\n${line.b}`} className="flex items-baseline justify-between gap-4">
            <span className="text-ink">
              {name(line.a)} + {name(line.b)}
            </span>
            <span className="font-mono text-[0.8125rem] text-muted tabular-nums">
              {format.number(line.n)} · {format.number(line.share, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Directional({ n }: { n: number }) {
  const t = useTranslations('results');
  return (
    <span title={t('directionalNote', { n })} className="rounded-md border border-line-strong px-1.5 py-0.5 text-[0.75rem] text-ink">
      {t('directional')}
      <span className="sr-only">: {t('directionalNote', { n })}</span>
    </span>
  );
}

/** Under the headline: the split bar, the ranking of more than two variants, a bar per option or label, or a few texts. */
function Summary({
  measure,
  question,
  variants,
  row,
  raw,
  spread,
  duels,
  percent,
  keyName,
  onPick,
  onEntry,
}: {
  measure: InsightMeasure;
  question: Question;
  variants: readonly string[];
  row: InsightRow;
  raw: Parameters<typeof segments>[1];
  spread: InsightRow | undefined;
  /** A ranking's duels: the same question's win rate. */
  duels: InsightRow | undefined;
  percent: (value: number) => string;
  keyName: (key: string | null) => string;
  onPick: (key: string, measure?: InsightMeasure, name?: string) => void;
  onEntry: () => void;
}) {
  const t = useTranslations('results');
  const format = useFormatter();
  const pickLabel = (name: string) => t('pick', { name });
  const split = segments(measure, raw, question);
  if (split.length > 0) {
    return (
      <SplitBar
        label={t('distribution')}
        pickLabel={pickLabel}
        onPick={(key) => onPick(key)}
        segments={split.map((segment) => ({ ...segment, name: keyName(segment.key), text: `${keyName(segment.key)} ${percent(segment.share)}` }))}
      />
    );
  }
  if (measure === 'win_rate' && row.ranking && row.ranking.length > 2) {
    const rates = row.value as Record<string, number>;
    return (
      <Table label={t('ranking')}>
        <THead>
          <tr>
            <TH>{t('ranking')}</TH>
            <TH numeric>{t('strength')}</TH>
            <TH numeric>{t('winRate')}</TH>
          </tr>
        </THead>
        <TBody>
          {row.ranking.map((rank, index) => (
            <TR key={rank.variant}>
              <TD>
                <span className="flex items-baseline gap-3">
                  <span className="font-mono text-[0.75rem] text-dim">{format.number(index + 1)}</span>
                  <button type="button" onClick={() => onPick(rank.variant)} className="font-mono text-[0.8125rem] text-ink hover:text-nav hover:underline">
                    {rank.variant}
                  </button>
                </span>
              </TD>
              <TD numeric>
                <span className="inline-flex items-baseline gap-2">
                  {percent(rank.strength)}
                  <span className="text-muted">{t('range', { low: percent(rank.low), high: percent(rank.high) })}</span>
                </span>
              </TD>
              <TD numeric>{percent(rates[rank.variant] ?? 0)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    );
  }
  const decimal = (value: number) => format.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const variantCell = (index: number, variant: string, onOpen?: () => void) => (
    <span className="flex items-baseline gap-3">
      <span className="font-mono text-[0.75rem] text-dim">{format.number(index + 1)}</span>
      {onOpen ? (
        <button type="button" onClick={onOpen} className="font-mono text-[0.8125rem] text-ink hover:text-nav hover:underline">
          {variant}
        </button>
      ) : (
        <span className="font-mono text-[0.8125rem] text-ink">{variant}</span>
      )}
    </span>
  );
  if (measure === 'rank') {
    // Every compared variant by its mean place, the best first; a variant's name opens the rankings that put it first.
    return (
      <Table label={t('places')}>
        <THead>
          <tr>
            <TH>{t('dimensions.variant')}</TH>
            <TH numeric>{t('meanPlace')}</TH>
            <TH numeric>{t('firstPlace')}</TH>
            <TH numeric>{t('duels')}</TH>
          </tr>
        </THead>
        <TBody>
          {rankLines(row, duels, variants).map((line, index) => (
            <TR key={line.variant}>
              <TD>{variantCell(index, line.variant, line.first > 0 ? () => onPick(line.variant, 'rank', t('pickFirst', { variant: line.variant })) : undefined)}</TD>
              <TD numeric>
                {line.mean === null ? (
                  '–'
                ) : (
                  <span className="inline-flex items-baseline gap-2">
                    {decimal(line.mean)}
                    {line.low !== undefined && line.high !== undefined && <span className="text-muted">{t('range', { low: decimal(line.low), high: decimal(line.high) })}</span>}
                  </span>
                )}
              </TD>
              <TD numeric>{line.n > 0 ? percent(line.first / line.n) : '–'}</TD>
              <TD numeric>{line.duels === null ? '–' : percent(line.duels)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    );
  }
  if (measure === 'scores') {
    // Every compared variant by its mean score, the hidden reference among them and marked, each other against it.
    const lines = scoreLines(row, variants);
    const hasReference = row.reference !== undefined;
    const signed = (value: number) => format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const one = (value: number) => format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return (
      <div className="flex flex-col gap-3">
        <Table label={t('scoresTable')}>
          <THead>
            <tr>
              <TH>{t('dimensions.variant')}</TH>
              <TH numeric>{t('meanScore')}</TH>
              <TH numeric>{t('medianScore')}</TH>
              {hasReference && <TH numeric>{t('againstReference')}</TH>}
            </tr>
          </THead>
          <TBody>
            {lines.map((line, index) => (
              <TR key={line.variant}>
                <TD>
                  <span className="flex items-baseline gap-3">
                    {variantCell(index, line.variant)}
                    {line.reference && <span className="text-[0.75rem] text-muted">{t('hiddenReference')}</span>}
                  </span>
                </TD>
                <TD numeric>
                  {line.mean === null ? (
                    '–'
                  ) : (
                    <span className="inline-flex items-baseline gap-2">
                      {one(line.mean)}
                      {line.low !== undefined && line.high !== undefined && line.low !== line.high && <span className="text-muted">{t('range', { low: one(line.low), high: one(line.high) })}</span>}
                    </span>
                  )}
                </TD>
                <TD numeric>{line.median === null ? '–' : format.number(line.median, { maximumFractionDigits: 1 })}</TD>
                {hasReference && (
                  <TD numeric>
                    {line.against === null ? (
                      '–'
                    ) : (
                      <span className="inline-flex items-baseline gap-2">
                        {signed(line.against.value)}
                        {line.against.low !== undefined && line.against.high !== undefined && line.against.low !== line.against.high && (
                          <span className="text-muted">{t('span', { low: signed(line.against.low), high: signed(line.against.high) })}</span>
                        )}
                      </span>
                    )}
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
        {hasReference && row.referenceHigh !== undefined && (
          <p className="text-[0.8125rem] text-muted">{t('referenceHigh', { high: format.number(row.referenceHigh), n: row.n, share: percent(row.n > 0 ? row.referenceHigh / row.n : 0) })}</p>
        )}
      </div>
    );
  }
  if (measure === 'best_worst' && question.type === 'best_worst') {
    const signed = (value: number) => format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Every compared variant by its score; the two counts open the answers that named it the best, or the worst.
    const end = (line: { variant: string; n: number }, which: 'best' | 'worst', count: number) =>
      count > 0 ? (
        <button
          type="button"
          onClick={() => onPick(`${which}:${line.variant}`, 'best_worst', t('pickEnd', { end: which === 'best' ? question.bestLabel : question.worstLabel, variant: line.variant }))}
          className="hover:text-nav hover:underline"
        >
          {percent(count / line.n)}
        </button>
      ) : line.n > 0 ? (
        percent(0)
      ) : (
        '–'
      );
    return (
      <Table label={t('scores')}>
        <THead>
          <tr>
            <TH>{t('dimensions.variant')}</TH>
            <TH numeric>{t('score')}</TH>
            <TH numeric>{question.bestLabel}</TH>
            <TH numeric>{question.worstLabel}</TH>
          </tr>
        </THead>
        <TBody>
          {endsLines(row, variants).map((line, index) => (
            <TR key={line.variant}>
              <TD>{variantCell(index, line.variant)}</TD>
              <TD numeric>
                <span className="inline-flex items-baseline gap-2">
                  {signed(line.score)}
                  {/* Signed ends read badly around a dash; an interval of no width (every answer the same) says nothing. */}
                  {line.low !== undefined && line.high !== undefined && line.low !== line.high && <span className="text-muted">{t('span', { low: signed(line.low), high: signed(line.high) })}</span>}
                </span>
              </TD>
              <TD numeric>{end(line, 'best', line.best)}</TD>
              <TD numeric>{end(line, 'worst', line.worst)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    );
  }
  if (measure === 'list') {
    const texts = (row.entries ?? []).slice(0, 3);
    return (
      <ul className="flex flex-col gap-2">
        {texts.map((entry) => (
          <li key={entry.response}>
            <button type="button" onClick={onEntry} className="w-full rounded-lg border border-line px-4 py-3 text-left text-sm break-words text-ink hover:bg-fill">
              {answerText(question, entry.value, entry.variants)}
            </button>
          </li>
        ))}
      </ul>
    );
  }
  // A bar per option (a choice of more than three) or label (a multi), or per value under a scale's mean.
  const source = measure === 'mean' ? spread : row;
  if (!source || typeof source.value === 'number') return null;
  const values = source.value;
  const under = measure === 'mean' ? spreadKeys(question) : null;
  const barName = (key: string) => (under ? spreadName(question.type, key) : keyName(key));
  const keys = under
    ? under
    : measure === 'frequency'
        ? Object.keys(values).sort((a, b) => (values[b] ?? 0) - (values[a] ?? 0) || a.localeCompare(b))
        : question.type === 'choice' && !picksSetItems(question)
          ? question.options.map((option) => option.key)
          : // A set's pick: every compared variant, the most picked first, then as the study lists them.
            [...new Set([...variants, ...Object.keys(values)])].sort((a, b) => (values[b] ?? 0) - (values[a] ?? 0) || variants.indexOf(a) - variants.indexOf(b));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[0.8125rem] text-muted">{measure === 'frequency' ? t('labels') : t('distribution')}</h3>
      <Bars
        label={measure === 'frequency' ? t('labels') : t('distribution')}
        pickLabel={(key) => pickLabel(barName(key))}
        onPick={(key) => onPick(key, measure === 'mean' ? 'distribution' : measure)}
        bars={keys.map((key) => ({ key, name: barName(key), share: values[key] ?? 0, text: percent(values[key] ?? 0) }))}
      />
    </div>
  );
}

/** The groups of the breakdown: n, the headline's number for each, how far it is from the whole, and its two moves. */
function Breakdown({
  measure,
  by,
  rows,
  loading,
  failed,
  top,
  valueName,
  worseUp,
  dimensionName,
  shown,
  onNarrow,
  onOpen,
}: {
  measure: InsightMeasure;
  by: InsightDimension;
  rows: InsightRow[] | undefined;
  loading: boolean;
  failed: boolean;
  top: Headline;
  valueName: string;
  worseUp: boolean;
  dimensionName: (dimension: InsightDimension) => string;
  shown: (value: number) => string;
  onNarrow: (group: Record<string, InsightScalar>) => void;
  onOpen: (group: Record<string, InsightScalar>) => void;
}) {
  const t = useTranslations('results');
  const format = useFormatter();
  const segmentWords = useSegmentWords();
  if (loading) return <Skeleton className="h-40" />;
  if (failed || !rows)
    return (
      <p role="alert" className="text-sm text-bad">
        {t('error')}
      </p>
    );
  const numbers = measure !== 'list';
  const compared = rows.map((row) => ({ row, ...compare(row, top.key, top) }));
  // The bars share one scale: the largest difference on the page, but never less than 10 points (or half a point of a
  // mean), so a small difference does not look large.
  const plain = isPlainMeasure(measure);
  const scale = Math.max(plain ? 0.5 : 0.1, ...compared.map((entry) => Math.abs(entry.difference ?? 0)));
  const differenceText = (difference: number) => format.number(plain ? difference : difference * 100, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: plain ? 2 : 1 });
  const groupName = (value: InsightScalar | undefined) => (value === null || value === undefined ? t('table.empty') : (segmentWords(by, value) ?? String(value)));
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-[0.8125rem] text-muted">{t('byDimension', { name: dimensionName(by) })}</h3>
      <Table label={t('byDimension', { name: dimensionName(by) })}>
        <THead>
          <tr>
            <TH>{dimensionName(by)}</TH>
            <TH numeric>{t('table.n')}</TH>
            {numbers && <TH numeric>{valueName}</TH>}
            {/* The difference is from the whole: in points for a share, in the measure's own units otherwise. */}
            {numbers && <TH>{plain ? t('table.difference') : t('table.differencePoints')}</TH>}
            <TH>
              <span className="sr-only">{t('table.actions')}</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {/* The whole first, so each group's difference is read against a number on the page. */}
          <TR className="bg-fill font-medium">
            <TD>{t('table.overall')}</TD>
            <TD numeric>{format.number(top.n)}</TD>
            {numbers && <TD numeric>{notEnough(top.n) ? '–' : shown(top.value)}</TD>}
            {numbers && <TD />}
            <TD />
          </TR>
          {compared.map(({ row, value, difference }) => {
            const group = row.group;
            const name = groupName(group[by]);
            return (
              <TR key={JSON.stringify(group)}>
                <TD className={cn('max-w-[16rem] truncate', group[by] === null && 'text-muted')}>{name}</TD>
                <TD numeric>{format.number(row.n)}</TD>
                {/* A group of fewer than five answers shows no number and no difference; under thirty, its number is tagged. */}
                {numbers && (
                  <TD numeric>
                    {value === null || notEnough(row.n) ? (
                      '–'
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        {shown(value)}
                        {directional(row.n) && <Badge>{t('directional')}</Badge>}
                      </span>
                    )}
                  </TD>
                )}
                {numbers && notEnough(row.n) && (
                  <TD>
                    <span className="text-[0.75rem] text-muted">{t('notEnough')}</span>
                  </TD>
                )}
                {numbers && !notEnough(row.n) && (
                  <TD>
                    <DifferenceBar
                      difference={difference}
                      ratio={difference === null ? 0 : Math.abs(difference) / scale}
                      text={difference === null ? '' : differenceText(difference)}
                      worseUp={worseUp}
                    />
                  </TD>
                )}
                <TD className="text-right">
                  <span className="inline-flex gap-1">
                    <Button variant="ghost" size="sm" aria-label={t('narrowTo', { name })} onClick={() => onNarrow(group)}>
                      {t('narrow')}
                    </Button>
                    <Button variant="ghost" size="sm" aria-label={t('answersOf', { name })} disabled={row.n === 0} onClick={() => onOpen(group)}>
                      {t('answers')}
                    </Button>
                  </span>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}

