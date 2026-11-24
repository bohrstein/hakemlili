'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { SEGMENT_KEYS, hasRole, measuresFor, segmentOf, type InsightDimension, type InsightMeasure } from '@hakemli/core';
import { getDataset, listFields, type Membership, type StudyRecord } from '@hakemli/db';
import { Button, EmptyState, Field, Select, XIcon, buttonClass } from '@hakemli/ui';
import { deskPath } from '@/lib/paths';
import { readView, viewSearch, type ResultsView } from '@/lib/results';
import { browserSupabase } from '@/lib/supabase/browser';
import { FreezeDialog } from './FreezeDialog';
import { Leads } from './Leads';
import { QuestionCard } from './QuestionCard';
import { useSegmentWords } from './segmentWords';
import { useInsight } from './useInsight';

const without = (filters: ResultsView['filters'], dimension: InsightDimension): ResultsView['filters'] =>
  Object.fromEntries(Object.entries(filters).filter(([key]) => key !== dimension));

/**
 * A study's results (docs/product/insights.md, "The page"), the page a study opens on: one card per question of the form,
 * in its order, under one breakdown control and the filters. The view lives in the address, so a view is a link. Before
 * the first answer there is nothing to break down: the page says so, with the way to the desk where there is one.
 */
export function Results({ org, study }: { org: Membership; study: StudyRecord }) {
  const t = useTranslations('results');
  const tOverview = useTranslations('studies.overview');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // The variants a set shows, in slot order: a card lists each of them, picked or not.
  const pairing = study.spec.pairing as { compare?: unknown } | undefined;
  const compared = study.form.layout === 'set' && Array.isArray(pairing?.compare) ? (pairing.compare as string[]) : [];
  // A pair and a set compare their variants: neither is broken down or filtered by them.
  const pair = study.form.layout !== 'single';

  const fields = useQuery({ queryKey: ['fields', study.dataset.id], queryFn: () => listFields(browserSupabase(), study.dataset.id) });
  const dataset = useQuery({ queryKey: ['dataset', study.dataset.id], queryFn: () => getDataset(browserSupabase(), study.dataset.id) });

  // A pair's variants are what it compares: it is never broken down or filtered by them (insights.md, "Dimensions").
  const view = useMemo((): ResultsView => {
    const read = readView(params);
    if (!pair) return read;
    return { by: read.by === 'variant' ? null : read.by, filters: without(read.filters, 'variant') };
  }, [params, pair]);
  const setView = (next: ResultsView) => router.replace(`${pathname}${viewSearch(next)}`, { scroll: false });

  // A person is named only among the organization's own members; a panel's answers break down by the people's bands
  // instead, in groups of five or more (D-046).
  const kind = (study.spec.audience as { kind?: string } | undefined)?.kind ?? 'internal';
  const internal = kind === 'internal';
  const dimensions: InsightDimension[] = [
    ...(fields.data ?? []).filter((field) => field.isDimension).map((field) => `field:${field.key}` as const),
    ...(pair ? [] : (['variant'] as const)),
    'import',
    ...(internal ? (['reviewer'] as const) : SEGMENT_KEYS.map((key) => `segment:${key}` as const)),
  ];
  const segmentWords = useSegmentWords();
  const dimensionName = (dimension: InsightDimension) => {
    if (dimension.startsWith('field:')) {
      const key = dimension.slice('field:'.length);
      return fields.data?.find((field) => field.key === key)?.label ?? key;
    }
    const segment = segmentOf(dimension);
    if (segment) return t(`segments.${segment}`);
    return t(`dimensions.${dimension as 'variant' | 'import' | 'reviewer'}`);
  };
  const filters = Object.entries(view.filters) as [InsightDimension, (string | number | boolean | null)[]][];
  const [freezing, setFreezing] = useState(false);
  const edits = hasRole(org.role, 'editor');
  const valueName = (dimension: InsightDimension) => (value: string | number | boolean | null) => (value === null ? t('table.empty') : (segmentWords(dimension, value) ?? String(value)));
  const viewText = [
    view.by ? t('freeze.viewBy', { name: dimensionName(view.by) }) : t('freeze.viewWhole'),
    ...filters.map(([dimension, values]) => `${dimensionName(dimension)}: ${values.map(valueName(dimension)).join(', ')}`),
  ].join(' · ');
  const bySegment = (view.by !== null && segmentOf(view.by) !== null) || filters.some(([dimension]) => segmentOf(dimension) !== null);

  // No answer to the first question with no filter: no answers at all (the same query as the frame's count).
  const first = study.form.questions[0];
  const [firstMeasure] = (first ? measuresFor(first, study.form.layout) : []) as InsightMeasure[];
  const answered = useInsight(first && firstMeasure ? { study: study.id, question: first.key, measure: firstMeasure, filters: {} } : null);
  if (answered.raw && (answered.raw[0]?.n ?? 0) === 0) {
    const desk = internal && (study.status === 'published' || study.status === 'paused');
    return (
      <EmptyState
        title={t('emptyTitle')}
        action={
          desk ? (
            <Link href={deskPath(study.id)} className={buttonClass({ variant: 'secondary' })}>
              {tOverview('desk')}
            </Link>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <Field label={t('breakdown')} className="w-full sm:w-72">
            <Select value={view.by ?? ''} onChange={(event) => setView({ ...view, by: (event.target.value || null) as InsightDimension | null })}>
              <option value="">{t('none')}</option>
              {dimensions.map((dimension) => (
                <option key={dimension} value={dimension}>
                  {dimensionName(dimension)}
                </option>
              ))}
            </Select>
          </Field>
          {bySegment && <p className="w-full text-[0.8125rem] text-muted sm:order-last">{t('segmentNote')}</p>}
          {edits && (
            <Button className="sm:order-last sm:ml-auto" onClick={() => setFreezing(true)}>
              {t('freeze.action')}
            </Button>
          )}
          {filters.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2">
              <span className="text-[0.8125rem] text-muted">{t('filters')}</span>
              <ul className="flex flex-wrap items-center gap-2">
                {filters.map(([dimension, values]) => {
                  const name = `${dimensionName(dimension)}: ${values.map(valueName(dimension)).join(', ')}`;
                  return (
                    <li key={dimension} className="flex h-9 max-w-full items-center gap-1 rounded-lg border border-line-strong bg-surface pr-1 pl-3 text-sm text-ink">
                      <span className="truncate">{name}</span>
                      <button
                        type="button"
                        aria-label={t('removeFilter', { name })}
                        onClick={() => {
                          setView({ ...view, filters: without(view.filters, dimension) });
                        }}
                        className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-fill hover:text-ink"
                      >
                        <XIcon aria-hidden className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
                <li>
                  <Button variant="ghost" size="sm" onClick={() => setView({ ...view, filters: {} })}>
                    {t('clearFilters')}
                  </Button>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>

      <FreezeDialog open={freezing} onClose={() => setFreezing(false)} org={org.slug} study={{ id: study.id, name: study.name }} view={view} viewText={viewText} />

      <Leads study={study.id} layout={study.form.layout} questions={study.form.questions} dimensions={dimensions} view={view} onView={setView} dimensionName={dimensionName} />

      <div className="flex flex-col gap-6">
        {study.form.questions.map((question, index) => (
          <QuestionCard
            key={question.key}
            study={study.id}
            layout={study.form.layout}
            variants={compared}
            question={question}
            number={index + 1}
            view={view}
            onView={setView}
            dimensionName={dimensionName}
            connectionId={dataset.data?.connectionId ?? null}
          />
        ))}
      </div>
    </div>
  );
}
