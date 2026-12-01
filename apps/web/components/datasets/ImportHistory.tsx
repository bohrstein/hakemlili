'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { DbError, removeImport, type ImportSummary } from '@hakemli/db';
import { Button, Dialog, TBody, TD, TH, THead, TR, Table, WarningCircleIcon, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';
import { ImportStatus } from './ImportStatus';
import { ProblemsDialog } from './ProblemsDialog';

/** Every import of a dataset, newest first, with what it did and the lines it could not take. */
export function ImportHistory({ imports, edits, onRefresh }: { imports: ImportSummary[]; edits?: boolean; onRefresh?: () => void }) {
  const t = useTranslations('datasets');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const queries = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState<ImportSummary | null>(null);
  const [removing, setRemoving] = useState<ImportSummary | null>(null);

  const goToItems = useCallback(
    (importId: string) => {
      const params = new URLSearchParams(search.toString());
      params.set('view', 'items');
      params.set('import', importId);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, search],
  );

  const remove = useMutation({
    mutationFn: (importRow: ImportSummary) => removeImport(browserSupabase(), importRow.id),
    onSuccess: () => {
      setRemoving(null);
      toast.show({ title: t('imports.removed'), tone: 'good' });
      void queries.invalidateQueries({ queryKey: ['imports'] });
      void queries.invalidateQueries({ queryKey: ['items'] });
      onRefresh?.();
    },
    onError: (error) => {
      const code = error instanceof DbError ? error.code : 'unavailable';
      toast.show({ title: code === 'conflict' || code === 'in_use' ? t('imports.removeBlocked') : tError(code), tone: 'bad' });
    },
  });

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
              <TR key={item.id} tone={item.status === 'failed' ? 'bad' : undefined}>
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
                  <div className="inline-flex flex-wrap items-center justify-end gap-1">
                    {item.counts.imported + item.counts.updated > 0 && (
                      <Button variant="ghost" size="sm" onClick={() => goToItems(item.id)}>
                        {t('imports.showItems')}
                      </Button>
                    )}
                    {item.counts.rejected + item.counts.mismatched > 0 && (
                      <Button variant="ghost" size="sm" onClick={() => setOpen(item)}>
                        {t('imports.showProblems')}
                      </Button>
                    )}
                    {edits && item.status === 'done' && (
                      <Button variant="ghost" size="sm" onClick={() => setRemoving(item)}>
                        {t('imports.remove')}
                      </Button>
                    )}
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <ProblemsDialog importId={open?.id ?? null} label={open?.label ?? ''} onClose={() => setOpen(null)} />
      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('imports.removeDialog.title', { label: removing?.label ?? '' })}
        description={t('imports.removeDialog.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)} disabled={remove.isPending}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => removing && remove.mutate(removing)}>
              {t('imports.removeDialog.confirm')}
            </Button>
          </>
        }
      />
    </section>
  );
}
