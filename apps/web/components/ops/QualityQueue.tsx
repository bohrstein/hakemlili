'use client';

import { useRouter } from 'next/navigation';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { formatMoney, isLocale } from '@hakemli/core';
import { DbError, decideFlag, type QualityFlag } from '@hakemli/db';
import { Badge, Button, Dialog, EmptyState, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');

/**
 * The open quality flags, oldest first (P1B-04, docs/product/quality-and-abuse.md). Confirming voids the answer's
 * earning and cannot be taken back, so it asks first; dismissing lets the earning mature.
 */
export function QualityQueue({ flags }: { flags: QualityFlag[] }) {
  const t = useTranslations('ops.quality');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<QualityFlag | null>(null);
  const seconds = (ms: number) => format.number(ms / 1000, { maximumFractionDigits: 1 });

  async function decide(flag: QualityFlag, decision: 'confirmed' | 'dismissed') {
    setBusy(true);
    try {
      await decideFlag(browserSupabase(), flag.id, decision);
      toast.show({ title: t(decision === 'confirmed' ? 'confirmedToast' : 'dismissedToast') });
      setConfirming(null);
      router.refresh();
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  const detail = (flag: QualityFlag) =>
    flag.kind === 'too_fast'
      ? t('detail.too_fast', { took: seconds(flag.detail.duration_ms ?? flag.durationMs), floor: seconds(flag.detail.floor_ms ?? 0) })
      : t('detail.same_side', { most: format.number(Math.max(flag.detail.left ?? 0, flag.detail.right ?? 0)), of: format.number(flag.detail.of ?? 12), side: t((flag.detail.left ?? 0) >= (flag.detail.right ?? 0) ? 'left' : 'right') });

  if (flags.length === 0) return <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />;

  return (
    <>
      <Table label={t('title')}>
        <THead>
          <TR>
            <TH>{t('table.signal')}</TH>
            <TH>{t('table.study')}</TH>
            <TH>{t('table.reviewer')}</TH>
            <TH numeric>{t('table.earning')}</TH>
            <TH>{t('table.when')}</TH>
            <TH>
              <span className="sr-only">{t('table.actions')}</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {flags.map((flag) => (
            <TR key={flag.id}>
              <TD>
                <div className="flex flex-col gap-1">
                  <Badge tone="warn">{t(`kinds.${flag.kind}`)}</Badge>
                  <span className="text-[0.8125rem] text-muted">{detail(flag)}</span>
                </div>
              </TD>
              <TD>
                <div className="flex flex-col">
                  <span className="text-ink">{flag.study}</span>
                  <span className="text-[0.8125rem] text-muted">{flag.org}</span>
                </div>
              </TD>
              <TD className={flag.reviewer === 'anonymous' ? 'text-muted' : undefined}>{flag.reviewer === 'anonymous' ? t('anonymous') : flag.reviewer}</TD>
              <TD numeric>{flag.earningMinor === null ? '–' : formatMoney(flag.earningMinor, 'TRY', isLocale(locale) ? locale : 'tr')}</TD>
              <TD className="text-muted">{format.dateTime(new Date(flag.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}</TD>
              <TD className="text-right whitespace-nowrap">
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void decide(flag, 'dismissed')}>
                  {t('dismiss')}
                </Button>
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming(flag)}>
                  {t('confirm')}
                </Button>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <Dialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        closeLabel={tCommon('close')}
        title={t('confirmTitle')}
        description={t('confirmBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={busy} onClick={() => confirming && void decide(confirming, 'confirmed')}>
              {t('confirm')}
            </Button>
          </>
        }
      />
    </>
  );
}
