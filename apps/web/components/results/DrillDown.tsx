'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { InsightDimension, InsightMeasure, InsightScalar, Layout, Question } from '@hakemli/core';
import { Dialog, Skeleton } from '@hakemli/ui';
import { PartView } from '@/components/datasets/ItemList';
import { answerIn, answerText } from '@/lib/results';
import { useInsight } from './useInsight';

/** A bar's answers: the measure the bar belongs to, the key it shows, and its name as the card shows it. */
export type AnswerPick = { measure: InsightMeasure; key: string; name: string };

/**
 * The answers behind a number (docs/product/insights.md, "The page"): the items with their first output through the
 * media route, their variants, the answer and, for an internal study, who gave it. The database sends at most 200 per
 * group, in the order of tasks; a bar's answers are those of them that gave its answer.
 */
export function DrillDown({
  open,
  onClose,
  study,
  question,
  filters,
  pick,
  layout,
  connectionId,
}: {
  open: boolean;
  onClose: () => void;
  study: string;
  question: Question;
  filters: Partial<Record<InsightDimension, InsightScalar[]>>;
  pick: AnswerPick | null;
  /** The study's layout: a set's pick is found by the variant in the picked slot. */
  layout?: Layout;
  connectionId: string | null;
}) {
  const t = useTranslations('results.drill');
  const tc = useTranslations('common');
  const format = useFormatter();
  const list = useInsight(open ? { study, question: question.key, measure: 'list', filters } : null);
  const row = list.rows?.[0];
  const sent = row?.entries ?? [];
  const entries = pick ? sent.filter((entry) => answerIn(pick.measure, pick.key, entry, question.type, layout)) : sent;
  return (
    <Dialog open={open} onClose={onClose} title={t('title')} description={t('lead')} closeLabel={tc('close')} className="w-[min(48rem,calc(100vw-2rem))]">
      {list.loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted">{t('empty')}</p>
      ) : (
        <div className="flex max-h-[65dvh] flex-col gap-3 overflow-y-auto pr-1">
          {pick && <p className="text-[0.8125rem] text-muted">{t('only', { name: pick.name })}</p>}
          {row && row.n > sent.length && <p className="text-[0.8125rem] text-muted">{t('limit', { shown: format.number(sent.length), total: format.number(row.n) })}</p>}
          <ol className="flex flex-col gap-3">
            {entries.map((entry) => (
              <li key={entry.response} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
                <div className={entry.items.length > 1 ? 'grid gap-3 sm:grid-cols-2' : 'flex flex-col gap-3'}>
                  {entry.items.map((id, index) => {
                    const output = entry.outputs[index];
                    return (
                      <div key={id} className="flex min-w-0 flex-col gap-1.5">
                        <span className="flex items-center gap-2 font-mono text-[0.75rem] text-muted">
                          <span className="truncate text-ink">{id}</span>
                          {entry.variants[index] ? <span>{entry.variants[index]}</span> : null}
                        </span>
                        {output && connectionId ? (
                          <PartView
                            connectionId={connectionId}
                            part={{ slot: 'output', position: 0, role: null, modality: output.modality, storageKey: output.key ?? null, source: output.source ?? null, text: output.text ?? null, format: output.format ?? null, mime: null }}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <div className="flex gap-2">
                    <dt className="text-muted">{t('answer')}</dt>
                    <dd className="font-medium text-ink">{answerText(question, entry.value, entry.variants)}</dd>
                  </div>
                  {entry.reviewer ? (
                    <div className="flex gap-2">
                      <dt className="text-muted">{t('reviewer')}</dt>
                      <dd className="text-ink">{entry.reviewer}</dd>
                    </div>
                  ) : null}
                </dl>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Dialog>
  );
}
