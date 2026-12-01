'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { bestVariant, insightRows, variantAsk, variantColumn, type InsightMeasure, type VariantColumn } from '@hakemli/core';
import { getStudy, insight, listStudies, listVariants, type Membership, type StudyRecord } from '@hakemli/db';
import { Button, CELL_LINK, InfoPopover, Skeleton, TBody, TD, TH, THead, TR, Table, cn } from '@hakemli/ui';
import { usePresetName } from '@/components/studies/words';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

/** The most recent studies a table can hold side by side. */
const STUDIES = 8;

/**
 * A dataset's variants across its studies (docs/product/insights.md, "Phase 2"): a row per variant, a column per
 * published study of the dataset, each study read in its first question's measure (core's `variantAsk`). The best of
 * a column is set in ink; an empty cell is a variant the study did not show.
 */
export function VariantsPanel({ org, datasetId }: { org: Membership; datasetId: string }) {
  const t = useTranslations('datasets.variants');
  const variants = useQuery({ queryKey: ['variants', datasetId], queryFn: () => listVariants(browserSupabase(), datasetId) });
  const studies = useQuery({
    queryKey: ['studies', org.id],
    queryFn: () => listStudies(browserSupabase(), org.id),
    select: (rows) =>
      rows
        .filter((row) => row.datasetId === datasetId && row.status !== 'draft')
        .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
        .slice(0, STUDIES),
  });
  const records = useQueries({ queries: (studies.data ?? []).map((row) => ({ queryKey: ['study', row.id], queryFn: () => getStudy(browserSupabase(), row.id) })) });
  const asked = records.flatMap((record) => {
    const study = record.data;
    const question = study?.form.questions[0];
    const ask = study && question ? variantAsk(question, study.form.layout) : null;
    return study && question && ask ? [{ study, question, ask }] : [];
  });
  const answers = useQueries({
    queries: asked.map(({ study, question, ask }) => ({
      queryKey: ['insight', { study: study.id, question: question.key, measure: ask.measure, filters: {}, ...(ask.byVariant ? { by: 'variant' } : {}) }],
      queryFn: () => insight(browserSupabase(), { study: study.id, question: question.key, measure: ask.measure, ...(ask.byVariant ? { by: ['variant' as const] } : {}) }),
    })),
  });

  const loading = variants.isPending || studies.isPending || records.some((r) => r.isPending) || answers.some((a) => a.isPending);
  if (loading) return <Skeleton className="h-40" aria-label={t('loading')} />;
  if (asked.length === 0) return <p className="text-sm text-muted">{t('none')}</p>;

  const columns = asked.map(({ study, question, ask }, index) => {
    const rows = answers[index]?.data?.rows ?? [];
    return { study, question, ask, column: variantColumn(ask, insightRows(ask.measure, rows, { seed: `${study.id}:${question.key}` })) };
  });
  const names = [...new Set([...(variants.data ?? []).map((v) => v.variant), ...columns.flatMap((c) => Object.keys(c.column.values))])];
  // How often each variant is the best in a column: a quick "overall" score across studies.
  const bestCounts: Record<string, number> = {};
  for (const { column } of columns) {
    const top = bestVariant(column);
    if (top) bestCounts[top] = (bestCounts[top] ?? 0) + 1;
  }
  return <VariantsTable org={org} columns={columns} names={names} bestCounts={bestCounts} />;
}

/** The filtered, rendered table. Split out so the filter state lives in the closest component to the chips. */
function VariantsTable({
  org,
  columns,
  names,
  bestCounts,
}: {
  org: Membership;
  columns: { study: StudyRecord; ask: ReturnType<typeof variantAsk> extends infer A ? Exclude<A, null> : never; column: VariantColumn }[];
  names: string[];
  bestCounts: Record<string, number>;
}) {
  const t = useTranslations('datasets.variants');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const presetName = usePresetName();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const toggle = (name: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const shownNames = useMemo(() => names.filter((name) => !hidden.has(name)), [names, hidden]);
  const anyHidden = hidden.size > 0;
  const shown = (measure: InsightMeasure, value: number) =>
    measure === 'best_worst'
      ? format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : measure === 'mean' || measure === 'rank' || measure === 'scores'
        ? format.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : format.number(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const what = (study: StudyRecord, measure: InsightMeasure, column: VariantColumn) => {
    const question = study.form.questions[0];
    const option = column.key && question && (question.type === 'choice' || question.type === 'multi') ? (question.options.find((o) => o.key === column.key)?.label ?? column.key) : column.key;
    return option ? t('measures.of', { option }) : t(`measures.${measure as 'win_rate' | 'share' | 'mean' | 'rank' | 'best_worst' | 'scores' | 'frequency'}`);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <InfoPopover label={tCommon('info')}>
          <p className="text-sm text-muted">{t('lead')}</p>
        </InfoPopover>
      </div>
      {names.length > 1 && (
        <div role="group" aria-label={t('filter')} className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.75rem] text-muted">{t('filter')}</span>
          {names.map((name) => {
            const on = !hidden.has(name);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(name)}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[0.75rem] font-mono transition-colors duration-100',
                  on ? 'border-mark bg-mark text-on-mark' : 'border-line-strong text-muted hover:bg-fill',
                )}
              >
                {name}
                {bestCounts[name] ? <span className={cn('text-[0.7rem]', on ? 'text-on-mark/80' : 'text-dim')}>★{bestCounts[name]}</span> : null}
              </button>
            );
          })}
          {anyHidden && (
            <Button variant="ghost" size="sm" onClick={() => setHidden(new Set())}>
              {t('clearFilter')}
            </Button>
          )}
        </div>
      )}
      <Table label={t('title')}>
        <THead>
          <tr>
            <TH>{t('variant')}</TH>
            <TH numeric>{t('best')}</TH>
            {columns.map(({ study, ask, column }) => (
              <TH key={study.id} numeric>
                <span className="flex flex-col items-end gap-0.5">
                  <Link href={orgPath(org.slug, 'studies', study.id, 'results')} className={cn(CELL_LINK, 'max-w-[14rem] truncate')}>
                    {study.name}
                  </Link>
                  <span className="text-[0.75rem] font-normal text-dim">
                    {presetName(study.form.preset)} · {what(study, ask.measure, column)}
                  </span>
                </span>
              </TH>
            ))}
          </tr>
        </THead>
        <TBody>
          {shownNames.map((name) => (
            <TR key={name}>
              <TD className="font-mono text-[0.8125rem] text-ink">{name}</TD>
              <TD numeric>
                {bestCounts[name] ? (
                  <span className="font-medium text-ink">{t('bestOf', { best: bestCounts[name] ?? 0, total: columns.length })}</span>
                ) : (
                  <span className="text-dim">–</span>
                )}
              </TD>
              {columns.map(({ study, ask, column }) => {
                const cell = column.values[name];
                const best = bestVariant(column) === name;
                return (
                  <TD key={study.id} numeric>
                    {cell ? (
                      <span className="inline-flex items-baseline gap-2">
                        <span className={cn(best ? 'font-semibold text-ink' : 'text-muted')}>{shown(ask.measure, cell.value)}</span>
                        {cell.n !== null && <span className="text-[0.75rem] text-dim">{t('n', { n: format.number(cell.n) })}</span>}
                      </span>
                    ) : (
                      <span className="text-dim">–</span>
                    )}
                  </TD>
                );
              })}
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
