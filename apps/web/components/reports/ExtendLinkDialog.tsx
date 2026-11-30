'use client';

import { useMutation } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { REPORT_LIMITS } from '@hakemli/core';
import { DbError, extendShareLink, type DbErrorCode, type ShareLinkRecord } from '@hakemli/db';
import { Button, Dialog, Field, Input, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';

type Problem = 'days' | 'forbidden' | 'not_found' | 'invalid' | 'unavailable';

const problemOf = (error: unknown): Exclude<Problem, 'days'> => {
  const code: DbErrorCode = error instanceof DbError ? error.code : 'unavailable';
  if (code === 'forbidden' || code === 'not_found' || code === 'invalid') return code;
  return 'unavailable';
};

/**
 * Picks a number of days (1 to 90) and extends a share link's expiry: the new expiry is `now()` plus the days. Shown
 * only for expired links; a live link has no reason to extend, and a revoked one cannot.
 */
export function ExtendLinkDialog({ open, onClose, link, onExtended }: { open: boolean; onClose: () => void; link: ShareLinkRecord | null; onExtended: () => void }) {
  const t = useTranslations('reports.extendDialog');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const toast = useToast();
  const [days, setDays] = useState(String(REPORT_LIMITS.defaultDays));
  const [problem, setProblem] = useState<Problem | null>(null);

  // Opened or closed, start the form fresh: the previous link's number does not bleed into the next.
  useEffect(() => {
    if (!open) return;
    setDays(String(REPORT_LIMITS.defaultDays));
    setProblem(null);
  }, [open, link?.id]);

  const extend = useMutation({
    mutationFn: ({ id, count }: { id: string; count: number }) => extendShareLink(browserSupabase(), id, count),
    onSuccess: (newExpiresAt) => {
      toast.show({ title: t('done', { date: format.dateTime(new Date(newExpiresAt), { dateStyle: 'long' }) }), tone: 'good' });
      onExtended();
      onClose();
    },
    onError: (error) => setProblem(problemOf(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!link) return;
    const count = Number(days);
    if (!Number.isInteger(count) || count < REPORT_LIMITS.minDays || count > REPORT_LIMITS.maxDays) return setProblem('days');
    setProblem(null);
    extend.mutate({ id: link.id, count });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('title')}
      description={t('lead')}
      closeLabel={tCommon('close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={extend.isPending}>
            {tCommon('cancel')}
          </Button>
          <Button variant="primary" type="submit" form="link-extend" loading={extend.isPending}>
            {t('submit')}
          </Button>
        </>
      }
    >
      <form id="link-extend" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label={t('days')} hint={t('daysHint', { max: REPORT_LIMITS.maxDays })} error={problem === 'days' ? t('problems.days', { max: REPORT_LIMITS.maxDays }) : undefined}>
          <Input type="number" inputMode="numeric" min={REPORT_LIMITS.minDays} max={REPORT_LIMITS.maxDays} value={days} onChange={(event) => setDays(event.target.value)} autoFocus className="w-32" />
        </Field>
        {problem && problem !== 'days' && (
          <p role="alert" className="text-sm text-bad">
            {t(`problems.${problem}`)}
          </p>
        )}
      </form>
    </Dialog>
  );
}
