'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { useState } from 'react';
import { hasRole, linkState, type LinkState } from '@hakemli/core';
import { DbError, listReports, removeReport, revokeShareLink, type ConnectionRecord, type Membership, type ReportRecord, type ShareLinkRecord } from '@hakemli/db';
import { Button, Dialog, EmptyState, TBody, TD, TH, THead, TR, Table, cn, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';
import { LinkDialog } from './LinkDialog';
import { UploadDialog, type Published } from './UploadDialog';

/**
 * An organization's reports (docs/product/surfaces.md, "Reports"): uploaded HTML reports, each with its share links,
 * who has one, until when, and how often it was opened. Editors upload, make links, revoke them and take reports down.
 */
export function Reports({ org, initial, connections }: { org: Membership; initial: ReportRecord[]; connections: ConnectionRecord[] }) {
  const t = useTranslations('reports');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const toast = useToast();
  const queries = useQueryClient();
  const edits = hasRole(org.role, 'editor');
  const [uploading, setUploading] = useState(false);
  const [linkFor, setLinkFor] = useState<ReportRecord | null>(null);
  const [revoking, setRevoking] = useState<ShareLinkRecord | null>(null);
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

  const upload = edits && (
    <Button variant="primary" onClick={() => setUploading(true)}>
      {t('add')}
    </Button>
  );
  const all = reports.data;

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <p className="max-w-[62ch] text-base text-muted">{t('lead')}</p>
        </div>
        {all.length > 0 && upload}
      </div>

      {all.length === 0 ? (
        <EmptyState title={t('empty.title')} body={edits ? t('empty.body') : t('empty.bodyViewer')} action={upload || undefined} />
      ) : (
        <div className="flex flex-col gap-6">
          {all.map((report) => (
            <ReportCard key={report.id} report={report} edits={edits} onLink={() => setLinkFor(report)} onRevoke={setRevoking} onRemove={() => setRemoving(report)} />
          ))}
        </div>
      )}

      <UploadDialog open={uploading} onClose={() => setUploading(false)} orgId={org.id} connections={connections} onPublished={published} />
      <LinkDialog open={linkFor !== null} onClose={() => setLinkFor(null)} report={linkFor} onMade={refresh} />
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

const STATE_TONE: Record<LinkState, string> = { live: 'text-good', expired: 'text-muted', revoked: 'text-bad' };

function ReportCard({ report, edits, onLink, onRevoke, onRemove }: { report: ReportRecord; edits: boolean; onLink: () => void; onRevoke: (link: ShareLinkRecord) => void; onRemove: () => void }) {
  const t = useTranslations('reports');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 }).getTime();
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' });
  const size = report.sizeBytes >= 1_000_000 ? format.number(report.sizeBytes / 1_000_000, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }) : format.number(report.sizeBytes / 1000, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 });
  const headingId = `report-${report.id}`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 id={headingId} className="type-heading break-words text-ink">
            {report.title}
          </h2>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted">
            <span className="rounded-md border border-line-strong px-1.5 py-0.5 text-[0.75rem] text-ink">{t(`kind.${report.kind}`)}</span>
            <span className="font-mono text-ink">{report.slug}</span>
            <span aria-hidden>·</span>
            <span>{report.publishedBy ? t('publishedBy', { date: date(report.publishedAt), by: report.publishedBy }) : t('publishedAt', { date: date(report.publishedAt) })}</span>
            <span aria-hidden>·</span>
            <span>{size}</span>
            <span aria-hidden>·</span>
            {report.kind === 'snapshot' ? (
              <span>{t('snapshotOf', { study: report.studyName ?? '' })}</span>
            ) : (
              <>
                <span>{report.connection ? t('media', { count: report.media, connection: report.connection.name }) : t('noMedia')}</span>
                <span aria-hidden>·</span>
                <span>{t('scripts', { count: report.scripts })}</span>
              </>
            )}
          </p>
        </div>
        {edits && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={onRemove}>
              {t('remove')}
            </Button>
            <Button onClick={onLink}>{t('newLink')}</Button>
          </div>
        )}
      </header>

      {report.links.length === 0 ? (
        <p className="text-sm text-muted">{edits ? t('noLinks') : t('noLinksViewer')}</p>
      ) : (
        <Table label={t('links', { title: report.title })}>
          <THead>
            <tr>
              <TH>{t('table.recipient')}</TH>
              <TH>{t('table.state')}</TH>
              <TH numeric>{t('table.opens')}</TH>
              <TH>{t('table.lastOpened')}</TH>
              {edits && (
                <TH>
                  <span className="sr-only">{t('table.actions')}</span>
                </TH>
              )}
            </tr>
          </THead>
          <TBody>
            {report.links.map((link) => {
              const state = linkState(link, now);
              return (
                <TR key={link.id}>
                  <TD className="max-w-[18rem]">
                    <span className="block truncate text-ink">{link.recipient}</span>
                    <span className="block truncate text-[0.75rem] text-muted">{link.createdBy ? t('createdBy', { date: date(link.createdAt), by: link.createdBy }) : t('created', { date: date(link.createdAt) })}</span>
                  </TD>
                  <TD>
                    <span className={cn('text-sm', STATE_TONE[state])}>{t(`state.${state}`, { date: date(state === 'revoked' ? (link.revokedAt ?? link.expiresAt) : link.expiresAt) })}</span>
                  </TD>
                  <TD numeric>{format.number(link.opens)}</TD>
                  <TD className="text-[0.8125rem] text-muted">{link.lastOpenedAt ? date(link.lastOpenedAt) : t('never')}</TD>
                  {edits && (
                    <TD className="text-right">
                      {state === 'live' && (
                        <Button variant="ghost" size="sm" aria-label={t('revokeFor', { recipient: link.recipient })} onClick={() => onRevoke(link)}>
                          {t('revoke')}
                        </Button>
                      )}
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </section>
  );
}
