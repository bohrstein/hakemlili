'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { ImportSummary } from '@hakemli/db';
import { Button, TBody, TD, TH, THead, TR, Table, WarningCircleIcon } from '@hakemli/ui';
import { ImportStatus } from './ImportStatus';
import { ProblemsDialog } from './ProblemsDialog';

/** Every import of a dataset, newest first, with what it did and the lines it could not take. */
export function ImportHistory({ imports }: { imports: ImportSummary[] }) {
  const t = useTranslations('datasets');
  const format = useFormatter();
  const [open, setOpen] = useState<ImportSummary | null>(null);

  return (
    <section aria-labelledby="imports-title" className="flex flex-col gap-5">
      <h2 id="imports-title" className="type-heading text-ink">
        {t('imports.label')}
      </h2>
      {imports.length === 0 ? (
        <p className="text-sm text-muted">{t('imports.empty')}</p>
      ) : (
        <Table label={t('imports.label')}>
          <THead>
            <TR>
              <TH>{t('imports.name')}</TH>
              <TH>{t('imports.status')}</TH>
              <TH numeric>{t('counts.lines')}</TH>
              <TH numeric>{t('counts.imported')}</TH>
              <TH numeric>{t('counts.updated')}</TH>
              <TH numeric>{t('counts.rejected')}</TH>
              <TH>{t('imports.started')}</TH>
              <TH>
                <span className="sr-only">{t('imports.showProblems')}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {imports.map((item) => (
              <TR key={item.id}>
                <TD>
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{item.label}</span>
                    <span className="max-w-[28ch] truncate font-mono text-[0.75rem] text-muted" title={item.sourceRef}>
                      {t(`imports.${item.source}`)} · {item.sourceRef}
                    </span>
                    {/* The blind-study warning stays with the import, not only on the screen that ran it. */}
                    {item.counts.blind > 0 && (
                      <span className="inline-flex items-center gap-1 text-[0.75rem] text-bad">
                        <WarningCircleIcon aria-hidden weight="fill" className="size-3.5 shrink-0" />
                        {t('blind.short', { count: item.counts.blind })}
                      </span>
                    )}
                  </span>
                </TD>
                <TD>
                  <ImportStatus status={item.status} />
                </TD>
                <TD numeric>{format.number(item.counts.lines)}</TD>
                <TD numeric>{format.number(item.counts.imported)}</TD>
                <TD numeric>{format.number(item.counts.updated)}</TD>
                <TD numeric className={item.counts.rejected > 0 ? 'text-bad' : undefined}>
                  {format.number(item.counts.rejected)}
                </TD>
                <TD className="whitespace-nowrap text-muted">{format.dateTime(new Date(item.startedAt), { dateStyle: 'medium', timeStyle: 'short' })}</TD>
                <TD className="text-right">
                  {item.counts.rejected + item.counts.mismatched > 0 && (
                    <Button variant="ghost" size="sm" onClick={() => setOpen(item)}>
                      {t('imports.showProblems')}
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <ProblemsDialog importId={open?.id ?? null} label={open?.label ?? ''} onClose={() => setOpen(null)} />
    </section>
  );
}
