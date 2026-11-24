'use client';

import { useQuery } from '@tanstack/react-query';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { formatMoney, isLocale, specText, studyMinutes, type Question } from '@hakemli/core';
import { getStudy, type StudyRecord, type StudySpend } from '@hakemli/db';
import { CodeBlock, SectionTitle, cn, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';
import { audienceOf } from './StudyFrame';
import { useDuration } from './words';

/**
 * What a study is (docs/product/studies.md): its figures, what its reviewers are asked, and its JSON definition, folded
 * away until someone opens it.
 */
export function StudyDetails({ initial, spend = null }: { initial: StudyRecord; spend?: StudySpend | null }) {
  const t = useTranslations('studies.overview');
  const tStudies = useTranslations('studies');
  const format = useFormatter();
  const toast = useToast();
  const duration = useDuration();
  const locale = useLocale();
  const moneyLocale = isLocale(locale) ? locale : 'tr';
  const study = useQuery({ queryKey: ['study', initial.id], queryFn: async () => (await getStudy(browserSupabase(), initial.id)) ?? initial, initialData: initial }).data;

  const spec = study.spec;
  const responsesPerTask = typeof spec.responses_per_task === 'number' ? spec.responses_per_task : 1;
  const shared = spec.response_mode === 'shared';
  const audience = audienceOf(study);
  const pairing = spec.pairing as { compare?: string[]; all_pairs?: true; hidden_reference?: string } | undefined;
  const date = (value: string | null) => (value ? format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' }) : null);

  return (
    <div className="flex flex-col gap-10">
      <section aria-label={t('figures')}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
          <Figure label={t('tasks')}>{study.taskCount === null ? t('none') : format.number(study.taskCount)}</Figure>
          <Figure label={t('responses')}>{format.number(responsesPerTask)}</Figure>
          <Figure label={t('time')}>{study.taskCount === null ? t('none') : duration(studyMinutes(study.form, study.taskCount, responsesPerTask))}</Figure>
          <Figure label={t('mode')} text>
            {shared ? t('shared') : t('independent')}
          </Figure>
          <Figure label={t('audience')} text>
            {audience.kind === 'link' ? t('linkAudience') : audience.kind === 'panel' ? t('panelAudience', { name: audience.panel ?? '' }) : t('internal')}
          </Figure>
          {study.groupCount !== null && <Figure label={t('groups')}>{format.number(study.groupCount)}</Figure>}
          {pairing?.compare && <Figure label={t('pairing')}>{pairing.compare.join(' · ')}</Figure>}
          {pairing?.all_pairs && (
            <Figure label={t('pairing')} text>
              {t('allPairs')}
            </Figure>
          )}
          {pairing?.hidden_reference && <Figure label={t('hiddenReference')}>{pairing.hidden_reference}</Figure>}
          {spend && spend.rewardMinor !== null && spend.currency !== null && (
            <>
              <Figure label={t('reward')}>{formatMoney(spend.rewardMinor, spend.currency, moneyLocale)}</Figure>
              <Figure label={t('spent')}>
                {spend.plannedMinor === null
                  ? formatMoney(spend.spentMinor, spend.currency, moneyLocale)
                  : t('spentOf', { spent: formatMoney(spend.spentMinor, spend.currency, moneyLocale), planned: formatMoney(spend.plannedMinor, spend.currency, moneyLocale) })}
              </Figure>
            </>
          )}
          {date(study.publishedAt) && <Figure label={t('publishedAt')}>{date(study.publishedAt)}</Figure>}
          {date(study.closedAt) && <Figure label={t('closedAt')}>{date(study.closedAt)}</Figure>}
        </dl>
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle>{t('asked')}</SectionTitle>
        <ol className="flex flex-col divide-y divide-line border-y border-line">
          {study.form.questions.map((question, index) => (
            <QuestionLine key={question.key} question={question} number={index + 1} />
          ))}
        </ol>
        {study.form.show.fields.length > 0 && <p className="text-[0.8125rem] text-muted">{t('fields', { fields: study.form.show.fields.join(', ') })}</p>}
      </section>

      <details className="group flex flex-col rounded-lg border border-line bg-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <SectionTitle level={2}>{t('specToggle')}</SectionTitle>
          <span aria-hidden className="text-muted transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-3 border-t border-line p-5">
          <CodeBlock code={specText(spec)} label={t('spec')} copyLabel={tStudies('spec.copy')} onCopied={() => toast.show({ title: tStudies('spec.copied'), tone: 'good' })} />
        </div>
      </details>
    </div>
  );
}

/** One figure: its name above, its value large. Numbers, dates and variant labels are data and set in mono; words are not. */
function Figure({ label, text = false, children }: { label: string; text?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className={cn('text-lg break-words text-ink', !text && 'font-mono tabular-nums')}>{children}</dd>
    </div>
  );
}

/** A question as the reviewer reads it: its words, then what they answer with. */
function QuestionLine({ question, number }: { question: Question; number: number }) {
  const t = useTranslations('studies.editor.questions');
  const pill = (key: string, label: string) => (
    <span key={key} className="rounded-md border border-line-strong px-2 py-0.5 text-[0.8125rem] text-ink">
      {label}
    </span>
  );
  const range = (text: string) => (
    <span className="text-[0.8125rem] text-muted">
      {text}
      {'minLabel' in question && question.minLabel && 'maxLabel' in question && question.maxLabel ? ` · ${question.minLabel} – ${question.maxLabel}` : ''}
    </span>
  );
  return (
    <li className="flex gap-4 py-4">
      <span className="w-5 shrink-0 font-mono text-sm text-muted tabular-nums">{number}</span>
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-[0.9375rem] font-medium text-ink">
          {question.label}
          {!question.required && <span className="ml-2 text-[0.8125rem] font-normal text-muted">{t('optional')}</span>}
        </span>
        {(question.type === 'choice' || question.type === 'multi') && question.options.length > 0 && (
          <span className="flex flex-wrap gap-1.5">{question.options.map((option) => pill(option.key, option.label))}</span>
        )}
        {question.type === 'scale' && range(t('scaleRange', { max: question.max }))}
        {question.type === 'slider' && range(t('sliderRange', { min: question.min, max: question.max }))}
        {question.type === 'multi_slider' && range(`${t('types.multi_slider')} · ${t('sliderRange', { min: question.min, max: question.max })}`)}
        {question.type === 'rank' && <span className="text-[0.8125rem] text-muted">{t('types.rank')}</span>}
        {question.type === 'text' && <span className="text-[0.8125rem] text-muted">{t('types.text')}</span>}
        {question.type === 'best_worst' && <span className="flex flex-wrap gap-1.5">{[question.bestLabel, question.worstLabel].map((label, index) => pill(String(index), label))}</span>}
      </div>
    </li>
  );
}
