'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { hasRole } from '@hakemli/core';
import { STUDY_STATUSES, listStudies, type Membership, type StudyRow, type StudyStatus as Status } from '@hakemli/db';
import { EmptyState, Kbd, Tab, TabList, Tabs, TBody, TD, TH, THead, TR, Table, buttonClass } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { StudyStatus } from './StudyStatus';
import { usePresetName } from './words';

// A key's name, the same in every language.
const NEW_KEY = 'N';
const FILTERS = ['all', ...STUDY_STATUSES] as const;
type Filter = (typeof FILTERS)[number];

/** The studies of an organization (docs/product/surfaces.md, "Studies"), filtered by state in the address. */
export function Studies({ org, initial, hasData }: { org: Membership; initial: StudyRow[]; hasData: boolean }) {
  const t = useTranslations('studies');
  const format = useFormatter();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const edits = hasRole(org.role, 'editor');
  const presetName = usePresetName();
  const studies = useQuery({ queryKey: ['studies', org.id], queryFn: () => listStudies(browserSupabase(), org.id), initialData: initial });

  const asked = search.get('status');
  const filter: Filter = FILTERS.includes(asked as Filter) ? (asked as Filter) : 'all';
  const show = useCallback(
    (next: string) => {
      const params = new URLSearchParams(search.toString());
      if (next === 'all') params.delete('status');
      else params.set('status', next);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, search],
  );

  const newPath = orgPath(org.slug, 'studies', 'new');
  const canCreate = edits && hasData;
  useKey(NEW_KEY, () => router.push(newPath), canCreate);

  const all = studies.data;
  const shown = filter === 'all' ? all : all.filter((study) => study.status === filter);
  const count = (status: Status) => all.filter((study) => study.status === status).length;

  const create = canCreate && (
    <Link href={newPath} aria-keyshortcuts={NEW_KEY} className={buttonClass({ variant: 'primary' })}>
      {t('add')}
      <span aria-hidden className="-mr-1.5 inline-flex">
        <Kbd>{NEW_KEY}</Kbd>
      </span>
    </Link>
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <p className="max-w-[62ch] text-base text-muted">{t('lead')}</p>
        </div>
        {all.length > 0 && create}
      </div>

      {all.length === 0 ? (
        hasData ? (
          <EmptyState title={t('empty.title')} body={edits ? t('empty.body') : t('empty.bodyViewer')} action={create || undefined} />
        ) : (
          <EmptyState
            title={t('noData.title')}
            body={t('noData.body')}
            action={
              <Link href={orgPath(org.slug, 'data', 'datasets')} className={buttonClass({ variant: edits ? 'primary' : 'secondary' })}>
                {t('noData.action')}
              </Link>
            }
          />
        )
      ) : (
        <div className="flex flex-col gap-6">
          <Tabs value={filter} onValueChange={show}>
            <TabList label={t('filter.label')}>
              {FILTERS.map((value) => (
                <Tab key={value} value={value}>
                  {t(`filter.${value}`)}
                  <span className="font-mono text-[0.75rem] text-muted tabular-nums">{value === 'all' ? all.length : count(value)}</span>
                </Tab>
              ))}
            </TabList>
          </Tabs>
          {shown.length === 0 ? (
            <p className="text-sm text-muted">{t('filter.none')}</p>
          ) : (
            <Table label={t('table.label')}>
              <THead>
                <TR>
                  <TH>{t('table.name')}</TH>
                  <TH>{t('table.form')}</TH>
                  <TH>{t('table.dataset')}</TH>
                  <TH numeric>{t('table.tasks')}</TH>
                  <TH>{t('table.status')}</TH>
                  <TH>{t('table.created')}</TH>
                </TR>
              </THead>
              <TBody>
                {shown.map((study) => (
                  <TR key={study.id}>
                    <TD className="font-medium">
                      <Link href={orgPath(org.slug, 'studies', study.id)} className="rounded-sm break-words underline-offset-4 hover:underline">
                        {study.name}
                      </Link>
                    </TD>
                    <TD className="text-muted">{presetName(study.preset)}</TD>
                    <TD className="text-muted">{study.datasetName}</TD>
                    <TD numeric>{study.taskCount === null ? <span className="text-muted">{t('table.notYet')}</span> : format.number(study.taskCount)}</TD>
                    <TD>
                      <StudyStatus status={study.status} />
                    </TD>
                    <TD className="whitespace-nowrap text-muted">{format.dateTime(new Date(study.createdAt), { dateStyle: 'medium' })}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </div>
      )}
    </div>
  );
}
