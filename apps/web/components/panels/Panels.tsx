'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { DbError, createPanel, type Membership, type PanelJoinMode, type PanelSummary } from '@hakemli/db';
import { Button, Dialog, EmptyState, Field, Input, Segmented, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');

/**
 * The organization's panels (D-046): its own reviewers, who join with a code it hands out. A panel's people are codes
 * here, never addresses. Editors and up make panels; everyone sees them.
 */
export function Panels({ org, panels, edits }: { org: Membership; panels: PanelSummary[]; edits: boolean }) {
  const t = useTranslations('panels');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<PanelJoinMode>('code');
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === '') return;
    setBusy(true);
    try {
      const made = await createPanel(browserSupabase(), org.id, { name: name.trim(), joinMode: mode });
      setCreating(false);
      router.push(orgPath(org.slug, 'panel', made.id));
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <p className="max-w-[64ch] text-base text-muted">{t('lead')}</p>
        </div>
        {edits && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t('create')}
          </Button>
        )}
      </div>

      {panels.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} />
      ) : (
        <Table label={t('table.label')}>
          <THead>
            <TR>
              <TH>{t('table.name')}</TH>
              <TH>{t('table.join')}</TH>
              <TH numeric>{t('table.active')}</TH>
              <TH numeric>{t('table.requested')}</TH>
            </TR>
          </THead>
          <TBody>
            {panels.map((panel) => (
              <TR key={panel.id}>
                <TD>
                  <Link href={orgPath(org.slug, 'panel', panel.id)} className="font-medium text-ink underline-offset-4 hover:underline">
                    {panel.name}
                  </Link>
                  <span className="block font-mono text-[0.8125rem] text-muted">{panel.slug}</span>
                </TD>
                <TD className="text-muted">{t(`join.${panel.joinMode}`)}</TD>
                <TD numeric>{format.number(panel.active)}</TD>
                <TD numeric>{format.number(panel.requested)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        closeLabel={tCommon('close')}
        title={t('createTitle')}
        description={t('createLead')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              {tCommon('cancel')}
            </Button>
            <Button type="submit" form="panel-create" variant="primary" loading={busy} disabled={name.trim() === ''}>
              {t('create')}
            </Button>
          </>
        }
      >
        <form id="panel-create" method="post" onSubmit={create} className="flex flex-col gap-5">
          <Field label={t('name')}>
            <Input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
          </Field>
          <div className="flex flex-col gap-2">
            <span className="text-[0.8125rem] leading-none font-medium text-ink">{t('joinLabel')}</span>
            <Segmented
              label={t('joinLabel')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'code', label: t('join.code') },
                { value: 'request', label: t('join.request') },
              ]}
            />
            <span className="text-[0.8125rem] text-muted">{t(`joinHint.${mode}`)}</span>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
