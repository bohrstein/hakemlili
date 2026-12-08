'use client';

import { useFormatter, useNow, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { LinkState } from '@hakemli/core';
import type { ReportRecord, ShareLinkRecord } from '@hakemli/db';
import { Button, CaretDownIcon, Status, TBody, TD, TH, THead, TR, Table, cn, useToast, type StatusTone } from '@hakemli/ui';
import { reportLinks } from '@/lib/reportFilters';

const STATE_TONE: Record<LinkState, StatusTone> = { live: 'good', expired: 'neutral', revoked: 'neutral' };

/**
 * One report card: its title, metadata, role-gated actions and its recipient links. The link table is kept behind a
 * native `<details>` so a page of thirty reports does not grow into a wall of tables; the summary carries the recipient
 * count. The "Extend" button sits beside "Revoke" on an expired link's row.
 * Live links (0029+) show a copy button on hover; clicking copies the URL to the clipboard.
 */
export function ReportCard({
  report,
  edits,
  shareOrigin,
  onLink,
  onRevoke,
  onExtend,
  onRemove,
}: {
  report: ReportRecord;
  edits: boolean;
  shareOrigin: string;
  onLink: () => void;
  onRevoke: (link: ShareLinkRecord) => void;
  onExtend: (link: ShareLinkRecord) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('reports');
  const format = useFormatter();
  const toast = useToast();
  const now = useNow({ updateInterval: 60_000 }).getTime();
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' });
  // In the recipient table the time rarely adds information and crowds narrow layouts: a date is enough.
  const day = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium' });
  const headingId = `report-${report.id}`;
  const entries = reportLinks(report, now);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function copyLink(link: ShareLinkRecord) {
    if (!link.token) return;
    const url = `${shareOrigin}/r/${link.token}`;
    void navigator.clipboard.writeText(url).then(() => {
      setCopiedId(link.id);
      toast.show({ title: t('copied'), tone: 'good' });
      setTimeout(() => setCopiedId((prev) => (prev === link.id ? null : prev)), 2000);
    });
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 id={headingId} className="type-heading break-words text-ink">
            {report.title}
          </h2>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted">
            <span className="rounded-md border border-line-strong px-1.5 py-0.5 text-[0.75rem] text-ink">{t(`kind.${report.kind}`)}</span>
            <span>{report.publishedBy ? t('publishedBy', { date: date(report.publishedAt), by: report.publishedBy }) : t('publishedAt', { date: date(report.publishedAt) })}</span>
            {report.studyName && (
              <>
                <span aria-hidden>·</span>
                <span>{t('snapshotOf', { study: report.studyName })}</span>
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

      {entries.length === 0 ? (
        <p className="text-sm text-muted">{edits ? t('noLinks') : t('noLinksViewer')}</p>
      ) : (
        <details className="group rounded-lg border border-line bg-fill/30 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium text-ink select-none hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current pointer-coarse:min-h-11">
            <span>{t('recipients.show', { count: entries.length })}</span>
            <CaretDownIcon weight="bold" aria-hidden className="size-4 shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="px-2 pb-3">
            <Table label={t('links', { title: report.title })}>
              <THead>
                <TR>
                  <TH>{t('table.recipient')}</TH>
                  <TH>{t('table.state')}</TH>
                  <TH numeric>{t('table.opens')}</TH>
                  <TH>{t('table.lastOpened')}</TH>
                  {edits && (
                    <TH>
                      <span className="sr-only">{t('table.actions')}</span>
                    </TH>
                  )}
                </TR>
              </THead>
              <TBody>
                {entries.map(({ link, state }) => (
                  <TR key={link.id} className="group">
                    <TD className="max-w-[14rem]">
                      <span className="block truncate text-ink">{link.recipient}</span>
                      <span className="block truncate text-[0.75rem] text-muted">{link.createdBy ? t('createdBy', { date: day(link.createdAt), by: link.createdBy }) : t('created', { date: day(link.createdAt) })}</span>
                      {edits && state === 'live' && link.token && (
                        <button
                          type="button"
                          aria-label={t('copyFor', { recipient: link.recipient })}
                          onClick={() => copyLink(link)}
                          className={cn(
                            'mt-0.5 py-1 text-[0.75rem] font-medium transition-colors pointer-coarse:py-2',
                            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
                            copiedId === link.id ? 'text-good' : 'text-muted hover:text-ink',
                          )}
                        >
                          {copiedId === link.id ? t('copied') : t('copy')}
                        </button>
                      )}
                      {edits && state === 'live' && !link.token && (
                        <span
                          className={cn(
                            'mt-0.5 block text-[0.75rem] text-muted italic transition-opacity',
                            'opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100',
                          )}
                        >
                          {t('copyLegacy')}
                        </span>
                      )}
                    </TD>
                    <TD className="max-w-[12rem] whitespace-normal">
                      <Status tone={STATE_TONE[state]} className="text-sm">{t(`state.${state}`, { date: day(state === 'revoked' ? (link.revokedAt ?? link.expiresAt) : link.expiresAt) })}</Status>
                    </TD>
                    <TD numeric>{format.number(link.opens)}</TD>
                    <TD className="text-[0.8125rem] text-muted">{link.lastOpenedAt ? day(link.lastOpenedAt) : t('never')}</TD>
                    {edits && (
                      <TD className="text-right whitespace-nowrap">
                        {state === 'live' && (
                          <Button variant="ghost" size="sm" aria-label={t('revokeFor', { recipient: link.recipient })} onClick={() => onRevoke(link)}>
                            {t('revoke')}
                          </Button>
                        )}
                        {state === 'expired' && (
                          <Button variant="secondary" size="sm" aria-label={t('extendFor', { recipient: link.recipient })} onClick={() => onExtend(link)}>
                            {t('extend')}
                          </Button>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </details>
      )}
    </section>
  );
}
