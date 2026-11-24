'use client';

import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { provinceName } from '@hakemli/core';
import { DbError, decidePanelRequest, type PanelRequest } from '@hakemli/db';
import { Badge, Button, EmptyState, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');

/**
 * The people waiting to join a panel that asks for approval (P1B-04). We see their address and their profile's bands to
 * decide; the company that owns the panel never does (D-046).
 */
export function PanelRequests({ requests }: { requests: PanelRequest[] }) {
  const t = useTranslations('ops.panels');
  const tReviewer = useTranslations('reviewer');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const gender = (code: string) => {
    const key = `genders.${code}` as Parameters<typeof tReviewer>[0];
    return tReviewer.has(key) ? tReviewer(key) : code;
  };

  async function decide(request: PanelRequest, decision: 'approve' | 'reject') {
    setBusy(true);
    try {
      await decidePanelRequest(browserSupabase(), request.panelId, request.code, decision);
      toast.show({ title: t(decision === 'approve' ? 'approvedToast' : 'rejectedToast', { code: request.code }) });
      router.refresh();
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  if (requests.length === 0) return <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />;

  return (
    <Table label={t('title')}>
      <THead>
        <TR>
          <TH>{t('table.panel')}</TH>
          <TH>{t('table.reviewer')}</TH>
          <TH>{t('table.profile')}</TH>
          <TH>{t('table.when')}</TH>
          <TH>
            <span className="sr-only">{t('table.actions')}</span>
          </TH>
        </TR>
      </THead>
      <TBody>
        {requests.map((request) => (
          <TR key={`${request.panelId}:${request.code}`}>
            <TD>
              <div className="flex flex-col">
                <span className="text-ink">{request.panelName}</span>
                <span className="text-[0.8125rem] text-muted">{request.org}</span>
              </div>
            </TD>
            <TD>
              <div className="flex flex-col">
                <span className="text-ink">{request.reviewer}</span>
                <span className="font-mono text-[0.8125rem] text-muted">{request.code}</span>
              </div>
            </TD>
            <TD>
              <div className="flex flex-col items-start gap-1">
                <Badge tone={request.ready ? 'good' : 'neutral'}>{t(request.ready ? 'ready' : 'notReady')}</Badge>
                {request.age !== null && (
                  <span className="text-[0.8125rem] text-muted">
                    {[request.age, request.gender ? gender(request.gender) : null, request.city ? (provinceName(request.city) ?? request.city) : null].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            </TD>
            <TD className="text-muted">{format.dateTime(new Date(request.joinedAt), { dateStyle: 'medium' })}</TD>
            <TD className="text-right whitespace-nowrap">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void decide(request, 'reject')}>
                {t('reject')}
              </Button>
              <Button variant="primary" size="sm" disabled={busy} onClick={() => void decide(request, 'approve')}>
                {t('approve')}
              </Button>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
