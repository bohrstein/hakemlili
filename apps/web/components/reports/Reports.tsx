'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useNow, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { hasRole } from '@hakemli/core';
import { DbError, listReports, removeReport, revokeShareLink, type ConnectionRecord, type Membership, type ReportRecord, type ShareLinkRecord } from '@hakemli/db';
import { Button, Dialog, EmptyState, Field, InfoPopover, Input, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';
import { DEFAULTS, applyFilters, readFilters, reportStudies, writeFilters, type ReportFilters as Filters } from '@/lib/reportFilters';
import { ExtendLinkDialog } from './ExtendLinkDialog';
import { LinkDialog } from './LinkDialog';
import { ReportCard } from './ReportCard';
import { ReportFilters } from './ReportFilters';
import { UploadDialog, type Published } from './UploadDialog';

/**
 * An organization's reports (docs/product/surfaces.md, "Reports"): uploaded HTML reports and frozen snapshots, each
 * with its share links, who has one, until when, how often it was opened. Editors upload, make links, extend expired
 * ones, revoke live ones and take reports down. A chip bar and three dropdowns at the top keep sort and filters in the
 * address, so a refresh keeps the view.
 */
export function Reports({ org, initial, connections }: { org: Membership; initial: ReportRecord[]; connections: ConnectionRecord[] }) {
  const t = useTranslations('reports');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const toast = useToast();
  const queries = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const edits = hasRole(org.role, 'editor');
  const [uploading, setUploading] = useState(false);
  const [linkFor, setLinkFor] = useState<ReportRecord | null>(null);
  const [revoking, setRevoking] = useState<ShareLinkRecord | null>(null);
  const [extending, setExtending] = useState<ShareLinkRecord | null>(null);
  const [removing, setRemoving] = useState<ReportRecord | null>(null);
  // Opens arrive while the page is open: read again every half minute.
  const reports = useQuery({ queryKey: ['reports', org.id], queryFn: () => listReports(browserSupabase(), org.id), initialData: initial, refetchInterval: 30_000 });
  const refresh = () => void queries.invalidateQueries({ queryKey: ['reports', org.id] });
  const failed = (error: unknown) => toast.show({ title: tError(error instanceof DbError ? error.code : 'unavailable'), tone: 'bad' });

  const revoke = useMutation({
    mutationFn: (link: ShareLinkRecord) => revokeShareLink(browserSupabase(), link.id),
    onSuccess: () => {
      setRevoking(null);
      toast.show({ title: t('revoked'), tone: 'good' });
      refresh();
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (report: ReportRecord) => removeReport(browserSupabase(), report.id),
    onSuccess: () => {
      setRemoving(null);
      toast.show({ title: t('removed'), tone: 'good' });
      refresh();
    },
    onError: failed,
  });

  function published(result: Published) {
    setUploading(false);
    toast.show({ title: t('published', { media: result.media, scripts: result.scripts }), tone: 'good' });
    refresh();
  }

  const urlFilters: Filters = useMemo(() => readFilters(params), [params]);
  // The search input is live local state: typing filters immediately, without waiting for the URL to update. The URL
  // catches up on a debounce so a refresh or a copied link keeps the search. External changes (reset button, back
  // navigation) sync back into the input via the effect below.
  const [queryInput, setQueryInput] = useState(urlFilters.query);
  useEffect(() => {
    setQueryInput(urlFilters.query);
  }, [urlFilters.query]);
  // The active filter: every URL-backed value, plus the live local search.
  const filters: Filters = useMemo(() => ({ ...urlFilters, query: queryInput }), [urlFilters, queryInput]);
  const now = useNow({ updateInterval: 60_000 }).getTime();
  const all = reports.data;
  const studies = useMemo(() => reportStudies(all), [all]);
  const shown = useMemo(() => applyFilters(all, filters, now), [all, filters, now]);

  const onFilterChange = useCallback(
    (change: Partial<Filters>) => {
      const next = writeFilters(params, change);
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // Debounced URL sync for the search box: keep the address in step with what the person typed, but do not run on every
  // keystroke so the router does not churn and the input stays smooth.
  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === urlFilters.query) return;
    const timer = setTimeout(() => onFilterChange({ query: trimmed }), 400);
    return () => clearTimeout(timer);
  }, [queryInput, urlFilters.query, onFilterChange]);

  const upload = edits && (
    <Button variant="primary" onClick={() => setUploading(true)}>
      {t('add')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex items-center gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <InfoPopover label={tCommon('info')}>
            <p className="text-sm text-muted">{t('lead')}</p>
          </InfoPopover>
        </div>
        {all.length > 0 && upload}
      </div>

      {all.length > 0 && (
        <Field label={t('search.label')} className="max-w-md">
          <Input
            type="search"
            autoComplete="off"
            placeholder={t('search.placeholder')}
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
          />
        </Field>
      )}

      {all.length === 0 ? (
        <EmptyState title={t('empty.title')} body={edits ? t('empty.body') : t('empty.bodyViewer')} action={upload || undefined} />
      ) : (
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <ReportFilters value={filters} studies={studies} onChange={onFilterChange} />
          {shown.length === 0 ? (
            <EmptyState title={t('filter.empty.title')} body={t('filter.empty.body')} action={<Button variant="secondary" onClick={() => onFilterChange(DEFAULTS)}>{t('filter.reset')}</Button>} />
          ) : (
            <div className="flex min-w-0 flex-col gap-6">
              {shown.map((report) => (
                <ReportCard
                  key={report.id}
                  report={report}
                  edits={edits}
                  onLink={() => setLinkFor(report)}
                  onRevoke={setRevoking}
                  onExtend={setExtending}
                  onRemove={() => setRemoving(report)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <UploadDialog open={uploading} onClose={() => setUploading(false)} orgId={org.id} connections={connections} onPublished={published} />
      <LinkDialog open={linkFor !== null} onClose={() => setLinkFor(null)} report={linkFor} onMade={refresh} />
      <ExtendLinkDialog open={extending !== null} onClose={() => setExtending(null)} link={extending} onExtended={refresh} />
      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={t('revokeDialog.title', { recipient: revoking?.recipient ?? '' })}
        description={t('revokeDialog.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={revoke.isPending} onClick={() => revoking && revoke.mutate(revoking)}>
              {t('revokeDialog.confirm')}
            </Button>
          </>
        }
      />
      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('removeDialog.title', { title: removing?.title ?? '' })}
        description={t('removeDialog.body', { links: removing?.links.length ?? 0 })}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => removing && remove.mutate(removing)}>
              {t('removeDialog.confirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}
