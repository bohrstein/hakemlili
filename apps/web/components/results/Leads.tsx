'use client';

import { useQueries } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { LEAD_MEASURES, headline, insightRows, leads, measuresFor, picksSetItems, type InsightDimension, type InsightMeasure, type Layout, type Lead, type Question } from '@hakemli/core';
import { insight } from '@hakemli/db';
import { Button, Skeleton } from '@hakemli/ui';
import { narrowTo, type ResultsView } from '@/lib/results';
import { browserSupabase } from '@/lib/supabase/browser';

type Found = { question: Question; measure: InsightMeasure; key: string | null; lead: Lead };

/**
 * The breakdowns that differ most (docs/product/insights.md, "Phase 2"), over every question the page can read so: each
 * group of each dimension against the rest of the answers, under the page's filters. At most three a question, in the
 * form's order; a click narrows the page to the group. A lead is a place to look, not a conclusion.
 */
export function Leads({
  study,
  layout,
  questions,
  dimensions,
  view,
  onView,
  dimensionName,
}: {
  study: string;
  layout: Layout;
  questions: readonly Question[];
  dimensions: readonly InsightDimension[];
  view: ResultsView;
  onView: (view: ResultsView) => void;
  dimensionName: (dimension: InsightDimension) => string;
}) {
  const t = useTranslations('results.leads');
  const tResults = useTranslations('results');
  const format = useFormatter();
  // A dimension the page is already narrowed by has one group: nothing to set against.
  const open = dimensions.filter((dimension) => !(dimension in view.filters));
  const read = questions.flatMap((question) => {
    const [measure] = measuresFor(question, layout) as [InsightMeasure, ...InsightMeasure[]];
    return LEAD_MEASURES.includes(measure) ? [{ question, measure }] : [];
  });
  const filters = Object.keys(view.filters).length > 0 ? { filters: view.filters } : {};
  const asks = read.flatMap(({ question, measure }) => [null, ...open].map((by) => ({ question, measure, by })));
  const answers = useQueries({
    queries: asks.map((ask) => ({
      // The same key as a card's, so the whole is asked once.
      queryKey: ['insight', { study, question: ask.question.key, measure: ask.measure, filters: view.filters, ...(ask.by ? { by: ask.by } : {}) }],
      queryFn: () => insight(browserSupabase(), { study, question: ask.question.key, measure: ask.measure, ...(ask.by ? { by: [ask.by] } : {}), ...filters }),
    })),
  });
  const loading = answers.some((answer) => answer.isPending);
  const found: Found[] = loading
    ? []
    : read.flatMap(({ question, measure }) => {
        const at = (by: InsightDimension | null) => answers[asks.findIndex((ask) => ask.question === question && ask.by === by)]?.data?.rows;
        const whole = at(null)?.[0];
        const top = headline(measure, insightRows(measure, whole ? [whole] : [])[0]);
        if (!top) return [];
        const breakdowns = open.map((dimension) => ({ dimension, rows: at(dimension) ?? [] }));
        return leads(measure, top.key, whole, breakdowns).map((lead) => ({ question, measure, key: top.key, lead }));
      });

  const percent = (value: number) => format.number(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const number = (measure: InsightMeasure, value: number) => (measure === 'mean' ? format.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : percent(value));
  // A share's difference is in points, a mean's in its own units.
  const signed = (measure: InsightMeasure, value: number) =>
    format.number(measure === 'mean' ? value : value * 100, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: measure === 'mean' ? 2 : 1 });
  const what = ({ question, measure, key }: Found) => {
    if (measure === 'mean') return tResults('table.mean').toLocaleLowerCase();
    if (key === null) return '';
    if (measure === 'win_rate' || (question.type === 'choice' && picksSetItems(question))) return key;
    return question.type === 'choice' || question.type === 'multi' ? (question.options.find((option) => option.key === key)?.label ?? key) : key;
  };

  if (read.length === 0 || open.length === 0) return null;
  return (
    <section aria-labelledby="leads" className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 sm:p-7">
      <div className="flex flex-col gap-1">
        <h2 id="leads" className="type-heading text-ink">
          {t('title')}
        </h2>
        <p className="max-w-[70ch] text-[0.8125rem] text-muted">{t('lead')}</p>
      </div>
      {loading ? (
        <Skeleton className="h-16" aria-label={t('loading')} />
      ) : found.length === 0 ? (
        <p className="text-sm text-muted">{t('none')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {found.map((entry) => {
            const { lead, measure } = entry;
            const group = lead.group === null ? tResults('table.empty') : String(lead.group);
            return (
              <li key={`${entry.question.key}:${lead.dimension}:${group}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium break-words text-ink">
                    {dimensionName(lead.dimension as InsightDimension)}: {group}
                  </span>
                  <span className="text-sm break-words text-muted">
                    {t('line', { question: entry.question.label, what: what(entry), value: number(measure, lead.value), rest: number(measure, lead.rest) })}
                  </span>
                  <span className="font-mono text-[0.8125rem] text-muted tabular-nums">
                    <span className={lead.difference.value > 0 ? 'text-good' : 'text-bad'}>
                      {t('difference', { difference: signed(measure, lead.difference.value), low: signed(measure, lead.difference.low), high: signed(measure, lead.difference.high) })}
                    </span>{' '}
                    · {t('counts', { n: format.number(lead.n), rest: format.number(lead.restN) })}
                  </span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onView(narrowTo(view, { [lead.dimension]: lead.group }))}>
                  {t('look')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
