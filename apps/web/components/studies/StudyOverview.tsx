'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { hasRole, specText, studyMinutes, type Question, formatMoney, isLocale } from '@hakemli/core';
import { DbError, getDataset, getStudy, listFields, previewStudy, setStudyStatus, type Membership, type StudyRecord, type StudyStatus as Status, type StudySpend } from '@hakemli/db';
import { ArrowLeftIcon, Button, CodeBlock, Dialog, buttonClass, cn, useToast } from '@hakemli/ui';
import { deskPath, orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { PreviewPanel } from './PreviewPanel';
import { StudyLinks } from './StudyLinks';
import { StudyStatus } from './StudyStatus';
import { StudyTabs } from './StudyTabs';
import { useDuration, usePresetName } from './words';

// A key's name, the same in every language.
const PREVIEW_KEY = 'P';

/**
 * A study that is no longer a draft, or any study for someone who cannot edit it: what it is, its tasks, its form and
 * its spec, the desk as a reviewer sees it, and the moves left in its life (docs/product/studies.md, "Lifecycle").
 * Changing a published study means duplicating it: the copy is a draft with the same spec.
 */
export function StudyOverview({ org, viewer, initial, spend = null, origin = '' }: { org: Membership; viewer: string; initial: StudyRecord; spend?: StudySpend | null; origin?: string }) {
  const t = useTranslations('studies.overview');
  const tStudies = useTranslations('studies');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const toast = useToast();
  const queries = useQueryClient();
  const presetName = usePresetName();
  const duration = useDuration();
  const edits = hasRole(org.role, 'editor');
  const [closing, setClosing] = useState(false);
  const [full, setFull] = useState(false);

  const study = useQuery({ queryKey: ['study', initial.id], queryFn: async () => (await getStudy(browserSupabase(), initial.id)) ?? initial, initialData: initial }).data;
  const dataset = useQuery({ queryKey: ['dataset', study.dataset.id], queryFn: () => getDataset(browserSupabase(), study.dataset.id) });
  const fields = useQuery({ queryKey: ['fields', study.dataset.id], queryFn: () => listFields(browserSupabase(), study.dataset.id) });
  // A published study's items are its frozen slice: the preview reads that list, not the definition again.
  const previewSpec = study.slice && study.status !== 'draft' ? { ...study.spec, slice: study.slice.name } : study.spec;
  const preview = useQuery({ queryKey: ['study-preview', org.id, previewSpec, study.form], queryFn: () => previewStudy(browserSupabase(), org.id, previewSpec, study.form), retry: false });

  const status = useMutation({
    mutationFn: (next: Exclude<Status, 'draft'>) => setStudyStatus(browserSupabase(), study.id, next),
    onSuccess: (_, next) => {
      setClosing(false);
      toast.show({ title: t(`done.${next}`), tone: 'good' });
      void queries.invalidateQueries({ queryKey: ['study', study.id] });
      void queries.invalidateQueries({ queryKey: ['studies', org.id] });
    },
    onError: (error) => {
      setClosing(false);
      toast.show({ title: error instanceof DbError && error.code === 'in_use' ? t('errors.in_use') : tError(error instanceof DbError ? error.code : 'unavailable'), tone: 'bad' });
    },
  });

  useKey(PREVIEW_KEY, () => setFull(true), !full);

  const spec = study.spec;
  const responsesPerTask = typeof spec.responses_per_task === 'number' ? spec.responses_per_task : 1;
  const shared = spec.response_mode === 'shared';
  const panelSlug = (study.spec as { audience?: { kind?: string; panel?: string } }).audience?.kind === 'panel' ? ((study.spec as { audience: { panel?: string } }).audience.panel ?? '') : null;
  const linked = (study.spec as { audience?: { kind?: string } }).audience?.kind === 'link';
  const locale = useLocale();
  const moneyLocale = isLocale(locale) ? locale : 'tr';
  const pairing = spec.pairing as { compare?: string[]; all_pairs?: true; hidden_reference?: string } | undefined;
  const date = (value: string | null) => (value ? format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' }) : null);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <Link href={orgPath(org.slug, 'studies')} className="inline-flex w-fit items-center gap-1.5 rounded-sm text-sm text-muted hover:text-ink">
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="type-title break-words text-ink">{study.name}</h1>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <StudyStatus status={study.status} />
              <span aria-hidden>·</span>
              <span>{presetName(study.form.preset)}</span>
              <span aria-hidden>·</span>
              <span>{study.dataset.name}</span>
              {study.slice && <span className="font-mono text-[0.8125rem]">{study.slice.name}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {edits && study.status === 'published' && (
              <Button loading={status.isPending && status.variables === 'paused'} onClick={() => status.mutate('paused')}>
                {t('pause')}
              </Button>
            )}
            {edits && study.status === 'paused' && (
              <Button loading={status.isPending && status.variables === 'published'} onClick={() => status.mutate('published')}>
                {t('resume')}
              </Button>
            )}
            {edits && (study.status === 'published' || study.status === 'paused') && (
              <Button variant="danger" onClick={() => setClosing(true)}>
                {t('close')}
              </Button>
            )}
            {edits && (
              <Link href={`${orgPath(org.slug, 'studies', 'new')}?from=${study.id}`} className={buttonClass({ variant: 'secondary' })}>
                {t('duplicate')}
              </Link>
            )}
            {/* Every member takes internal studies (surfaces.md, "Roles in a company"): the way to the desk, while it takes answers.
                A panel's study is its panel's to take, not the team's (D-046). */}
            {(study.status === 'published' || study.status === 'paused') && panelSlug === null && !linked && (
              <Link href={deskPath(study.id)} className={buttonClass({ variant: 'secondary' })}>
                {t('desk')}
              </Link>
            )}
            <Button variant="primary" kbd={PREVIEW_KEY} onClick={() => setFull(true)}>
              {t('preview')}
            </Button>
          </div>
        </div>
        {study.status !== 'draft' && <StudyTabs org={org.slug} study={study.id} current="overview" />}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {linked && study.status !== 'draft' && (
            <div className="rounded-lg border border-line bg-surface p-5 sm:p-6">
              <StudyLinks studyId={study.id} edits={hasRole(org.role, 'editor') && study.status !== 'closed'} origin={origin} />
            </div>
          )}
          <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 sm:p-6">
            <h2 className="type-heading text-ink">{t('form')}</h2>
            <ol className="flex flex-col gap-3">
              {study.form.questions.map((question, index) => (
                <QuestionSummary key={question.key} question={question} number={index + 1} />
              ))}
            </ol>
            {study.form.show.fields.length > 0 && <p className="text-[0.8125rem] text-muted">{t('fields', { fields: study.form.show.fields.join(', ') })}</p>}
          </section>

          <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 sm:p-6">
            <div className="flex flex-col gap-1">
              <h2 className="type-heading text-ink">{t('spec')}</h2>
              <p className="text-[0.8125rem] text-muted">{tStudies('spec.copyBody')}</p>
            </div>
            <CodeBlock code={specText(spec)} label={t('spec')} copyLabel={tStudies('spec.copy')} onCopied={() => toast.show({ title: tStudies('spec.copied'), tone: 'good' })} />
          </section>
        </div>

        <aside aria-label={t('figures')} className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 lg:sticky lg:top-24">
          <h2 className="type-heading text-ink">{t('figures')}</h2>
          <dl className="flex flex-col gap-2.5 text-sm">
            <Figure label={t('tasks')}>{study.taskCount === null ? t('none') : format.number(study.taskCount)}</Figure>
            {study.groupCount !== null && <Figure label={t('groups')}>{format.number(study.groupCount)}</Figure>}
            <Figure label={t('responses')}>{format.number(responsesPerTask)}</Figure>
            <Figure label={t('time')}>{study.taskCount === null ? t('none') : duration(studyMinutes(study.form, study.taskCount, responsesPerTask))}</Figure>
            <Figure label={t('mode')} text>
              {shared ? t('shared') : t('independent')}
            </Figure>
            <Figure label={t('audience')} text>
              {linked ? t('linkAudience') : panelSlug === null ? t('internal') : t('panelAudience', { name: panelSlug })}
            </Figure>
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
            {pairing?.compare && <Figure label={t('pairing')}>{pairing.compare.join(' · ')}</Figure>}
            {pairing?.hidden_reference && <Figure label={t('hiddenReference')}>{pairing.hidden_reference}</Figure>}
            {pairing?.all_pairs && (
              <Figure label={t('pairing')} text>
                {t('allPairs')}
              </Figure>
            )}
            {date(study.publishedAt) && <Figure label={t('publishedAt')}>{date(study.publishedAt)}</Figure>}
            {date(study.closedAt) && <Figure label={t('closedAt')}>{date(study.closedAt)}</Figure>}
          </dl>
          <p className="border-t border-line pt-4 text-[0.8125rem] text-muted">{study.status === 'draft' ? t('draftNote') : t('frozenNote')}</p>
        </aside>
      </div>

      <PreviewPanel
        inline={false}
        form={study.form}
        preview={preview.data}
        loading={preview.isPending}
        failed={preview.isError}
        fields={fields.data ?? []}
        connectionId={dataset.data?.connectionId ?? null}
        viewer={viewer}
        full={full}
        onFull={setFull}
      />

      <Dialog
        open={closing}
        onClose={() => setClosing(false)}
        title={t('closeDialog.title', { name: study.name })}
        description={t('closeDialog.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={status.isPending} onClick={() => status.mutate('closed')}>
              {t('closeDialog.confirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}

/** One line of the figures. Numbers, dates and variant labels are data and set in mono; words are not. */
function Figure({ label, text = false, children }: { label: string; text?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className={cn('text-right text-ink', !text && 'font-mono tabular-nums')}>{children}</dd>
    </div>
  );
}

function QuestionSummary({ question, number }: { question: Question; number: number }) {
  const t = useTranslations('studies.editor.questions');
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line p-3">
      <span className="flex flex-wrap items-baseline gap-2 text-[0.8125rem] text-muted">
        {t('number', { number })}
        <span className="font-mono text-[0.75rem] text-dim">{question.key}</span>
        {!question.required && <span>{t('optional')}</span>}
      </span>
      <span className="text-sm font-medium text-ink">{question.label}</span>
      {(question.type === 'choice' || question.type === 'multi') && question.options.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {question.options.map((option) => (
            <span key={option.key} className="rounded-md border border-line-strong px-2 py-0.5 text-[0.8125rem] text-ink">
              {option.label}
            </span>
          ))}
        </span>
      )}
      {question.type === 'scale' && (
        <span className="text-[0.8125rem] text-muted">
          {t('scaleRange', { max: question.max })}
          {question.minLabel && question.maxLabel ? ` · ${question.minLabel} – ${question.maxLabel}` : ''}
        </span>
      )}
      {question.type === 'slider' && (
        <span className="text-[0.8125rem] text-muted">
          {t('sliderRange', { min: question.min, max: question.max })}
          {question.minLabel && question.maxLabel ? ` · ${question.minLabel} – ${question.maxLabel}` : ''}
        </span>
      )}
      {question.type === 'rank' && <span className="text-[0.8125rem] text-muted">{t('types.rank')}</span>}
      {question.type === 'multi_slider' && (
        <span className="text-[0.8125rem] text-muted">
          {t('types.multi_slider')} · {t('sliderRange', { min: question.min, max: question.max })}
          {question.minLabel && question.maxLabel ? ` · ${question.minLabel} – ${question.maxLabel}` : ''}
        </span>
      )}
      {question.type === 'best_worst' && (
        <span className="flex flex-wrap gap-1.5">
          {[question.bestLabel, question.worstLabel].map((label, index) => (
            <span key={index} className="rounded-md border border-line-strong px-2 py-0.5 text-[0.8125rem] text-ink">
              {label}
            </span>
          ))}
        </span>
      )}
    </li>
  );
}
