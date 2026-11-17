'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { REPORT_LIMITS } from '@hakemli/core';
import { Button, CodeBlock, Dialog, Field, Input, useToast } from '@hakemli/ui';

type Made = { id: string; url: string; expiresAt: string };

/**
 * A new link to a report for one recipient. The address is shown here once: only its hash is stored, so closing this
 * dialog is the last time anyone can copy it.
 */
export function LinkDialog({ open, onClose, report, onMade }: { open: boolean; onClose: () => void; report: { id: string; title: string } | null; onMade: () => void }) {
  const t = useTranslations('reports.link');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const toast = useToast();
  const [recipient, setRecipient] = useState('');
  const [days, setDays] = useState(String(REPORT_LIMITS.defaultDays));
  const [problem, setProblem] = useState<'recipient' | 'days' | 'forbidden' | 'not_configured' | 'unavailable' | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);

  function close() {
    setMade(null);
    setRecipient('');
    setDays(String(REPORT_LIMITS.defaultDays));
    setProblem(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!report) return;
    const name = recipient.trim();
    const count = Number(days);
    if (!name || name.length > REPORT_LIMITS.recipientLength) return setProblem('recipient');
    if (!Number.isInteger(count) || count < REPORT_LIMITS.minDays || count > REPORT_LIMITS.maxDays) return setProblem('days');
    setProblem(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/reports/${report.id}/links`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient: name, days: count }) });
      const body = (await response.json().catch(() => null)) as (Made & { code?: string }) | null;
      if (!response.ok || !body) return setProblem(body?.code === 'forbidden' || body?.code === 'not_configured' ? body.code : 'unavailable');
      setMade(body);
      onMade();
    } catch {
      setProblem('unavailable');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={made ? t('madeTitle') : t('title', { report: report?.title ?? '' })}
      description={made ? t('madeLead', { date: format.dateTime(new Date(made.expiresAt), { dateStyle: 'long' }) }) : t('lead')}
      closeLabel={tCommon('close')}
      footer={
        made ? (
          <Button variant="primary" onClick={close}>
            {t('done')}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              {tCommon('cancel')}
            </Button>
            <Button variant="primary" type="submit" form="link-create" loading={busy}>
              {t('submit')}
            </Button>
          </>
        )
      }
    >
      {made ? (
        <CodeBlock code={made.url} label={t('address')} copyLabel={t('copy')} onCopied={() => toast.show({ title: t('copied'), tone: 'good' })} />
      ) : (
        <form id="link-create" onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label={t('recipient')} hint={t('recipientHint')} error={problem === 'recipient' ? t('problems.recipient') : undefined}>
            <Input value={recipient} maxLength={REPORT_LIMITS.recipientLength} onChange={(event) => setRecipient(event.target.value)} autoFocus />
          </Field>
          <Field label={t('days')} hint={t('daysHint', { max: REPORT_LIMITS.maxDays })} error={problem === 'days' ? t('problems.days', { max: REPORT_LIMITS.maxDays }) : undefined}>
            <Input type="number" inputMode="numeric" min={REPORT_LIMITS.minDays} max={REPORT_LIMITS.maxDays} value={days} onChange={(event) => setDays(event.target.value)} className="w-32" />
          </Field>
          {problem && problem !== 'recipient' && problem !== 'days' && (
            <p role="alert" className="text-sm text-bad">
              {t(`problems.${problem}`)}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}
