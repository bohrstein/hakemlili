'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { hasRole, measuresFor, type InsightMeasure } from '@hakemli/core';
import { DbError, getDataset, getStudy, listFields, listStudyLinks, previewStudy, setStudyStatus, type Membership, type StudyRecord, type StudyStatus as Status } from '@hakemli/db';
import { ArrowLeftIcon, Button, Dialog, Progress, buttonClass, useToast } from '@hakemli/ui';
import { useInsight } from '@/components/results/useInsight';
import { deskPath, orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { PreviewPanel } from './PreviewPanel';
import { CopySpecDialog } from './SpecDialogs';
import { StudyLinks } from './StudyLinks';
import { StudyStatus } from './StudyStatus';
import { StudyTabs } from './StudyTabs';
import { usePresetName } from './words';

// A key's name, the same in every language.
const PREVIEW_KEY = 'P';

/** Who answers a study, read from its spec: the team, a panel (by slug) or anyone with a link. */
export function audienceOf(study: StudyRecord): { kind: 'internal' | 'panel' | 'link'; panel: string | null } {
  const audience = (study.spec as { audience?: { kind?: string; panel?: string } }).audience;
  if (audience?.kind === 'panel') return { kind: 'panel', panel: audience.panel ?? '' };
  if (audience?.kind === 'link') return { kind: 'link', panel: null };
  return { kind: 'internal', panel: null };
}

/**
 * A study that is no longer a draft, or any study for someone who cannot edit it, around one of its pages (results or
 * definition): its name, how far its answers have come, the one move that matters now and the rest beside it, the desk
 * as a reviewer sees it, and the tabs. Changing a published study means duplicating it: the copy is a draft.
 */
export function StudyFrame({
  org,
  viewer,
  initial,
  origin = '',
  current,
  children,
}: {
  org: Membership;
  viewer: string;
  initial: StudyRecord;
  origin?: string;
  current: 'results' | 'details';
  children: ReactNode;
}) {
  const t = useTranslations('studies.overview');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const toast = useToast();
  const queries = useQueryClient();
  const presetName = usePresetName();
  const edits = hasRole(org.role, 'editor');
  const [closing, setClosing] = useState(false);
  const [full, setFull] = useState(false);
  const [copying, setCopying] = useState(false);
  const [linking, setLinking] = useState(false);

  const study = useQuery({ queryKey: ['study', initial.id], queryFn: async () => (await getStudy(browserSupabase(), initial.id)) ?? initial, initialData: initial }).data;
  const dataset = useQuery({ queryKey: ['dataset', study.dataset.id], queryFn: () => getDataset(browserSupabase(), study.dataset.id) });
  const fields = useQuery({ queryKey: ['fields', study.dataset.id], queryFn: () => listFields(browserSupabase(), study.dataset.id) });
  // A published study's items are its frozen slice: the preview reads that list, not the definition again.
  const previewSpec = study.slice && study.status !== 'draft' ? { ...study.spec, slice: study.slice.name } : study.spec;
  const preview = useQuery({ queryKey: ['study-preview', org.id, previewSpec, study.form], queryFn: () => previewStudy(browserSupabase(), org.id, previewSpec, study.form), retry: false });
  const audience = audienceOf(study);
  const live = study.status === 'published' || study.status === 'paused';
  const links = useQuery({ queryKey: ['study-links', study.id], queryFn: () => listStudyLinks(browserSupabase(), study.id), enabled: audience.kind === 'link' && study.status !== 'draft' });

  // How many answers have come: the first question's, as the results page asks for it (the same query, asked once).
  const first = study.form.questions[0];
  const [measure] = (first ? measuresFor(first, study.form.layout) : []) as InsightMeasure[];
  const answers = useInsight(study.status !== 'draft' && first && measure ? { study: study.id, question: first.key, measure, filters: {} } : null);
  const done = answers.raw ? (answers.raw[0]?.n ?? 0) : null;
  const responsesPerTask = typeof study.spec.responses_per_task === 'number' ? study.spec.responses_per_task : 1;
  const total = study.taskCount === null ? null : study.taskCount * (study.spec.response_mode === 'shared' ? 1 : responsesPerTask);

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

  // Every member takes internal studies (surfaces.md, "Roles in a company"); a panel's study is its panel's to take (D-046).
  const desk = live && audience.kind === 'internal';
  const openLinks = (links.data ?? []).filter((link) => link.revokedAt === null).length;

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
              <span aria-hidden>·</span>
              <span>{audience.kind === 'link' ? t('linkAudience') : audience.kind === 'panel' ? t('panelAudience', { name: audience.panel ?? '' }) : t('internal')}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {audience.kind === 'link' && study.status !== 'draft' && (
              <Button variant={live ? 'primary' : 'secondary'} onClick={() => setLinking(true)}>
                {t('links', { count: openLinks })}
              </Button>
            )}
            {desk && (
              <Link href={deskPath(study.id)} className={buttonClass({ variant: 'primary' })}>
                {t('desk')}
              </Link>
            )}
            <Button variant={desk || (audience.kind === 'link' && live) ? 'secondary' : 'primary'} kbd={PREVIEW_KEY} onClick={() => setFull(true)}>
              {t('preview')}
            </Button>
          </div>
        </div>
        {study.status !== 'draft' && done !== null && total !== null && total > 0 && (
          <div className="flex max-w-md items-center gap-3">
            <Progress value={done} max={total} label={t('progressLabel')} className="flex-1" />
            <span className="shrink-0 font-mono text-[0.8125rem] text-muted tabular-nums">{t('progress', { done: format.number(done), total: format.number(total) })}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          {study.status !== 'draft' ? <StudyTabs org={org.slug} study={study.id} current={current} /> : <span />}
          <div className="flex flex-wrap items-center gap-1">
            {edits && study.status === 'published' && (
              <Button variant="ghost" size="sm" loading={status.isPending && status.variables === 'paused'} onClick={() => status.mutate('paused')}>
                {t('pause')}
              </Button>
            )}
            {edits && study.status === 'paused' && (
              <Button variant="ghost" size="sm" loading={status.isPending && status.variables === 'published'} onClick={() => status.mutate('published')}>
                {t('resume')}
              </Button>
            )}
            {edits && (
              <Link href={`${orgPath(org.slug, 'studies', 'new')}?from=${study.id}`} className={buttonClass({ variant: study.status === 'closed' ? 'secondary' : 'ghost', size: 'sm' })}>
                {t('duplicate')}
              </Link>
            )}
            <Button variant="ghost" size="sm" onClick={() => setCopying(true)}>
              {t('copySpec')}
            </Button>
            {edits && live && (
              <Button variant="ghost" size="sm" className="text-bad" onClick={() => setClosing(true)}>
                {t('close')}
              </Button>
            )}
          </div>
        </div>
      </div>

      {children}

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

      <CopySpecDialog open={copying} spec={study.spec} onClose={() => setCopying(false)} />

      {audience.kind === 'link' && (
        <Dialog open={linking} onClose={() => setLinking(false)} title={t('links', { count: openLinks })} closeLabel={tCommon('close')} className="w-[min(46rem,calc(100vw-2rem))]">
          <StudyLinks studyId={study.id} edits={edits && study.status !== 'closed'} origin={origin} titled={false} />
        </Dialog>
      )}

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
