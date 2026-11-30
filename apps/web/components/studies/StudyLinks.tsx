'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { DbError, createStudyLink, listStudyLinks, revokeStudyLink } from '@hakemli/db';
import { Button, CodeBlock, Dialog, Field, Input, SectionTitle, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { publicTestPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');

/**
 * A study's public links (D-046): whoever holds one takes the study, with an account or without. A new link is shown
 * once; afterwards only its first characters are known. Editors make and revoke links.
 */
export function StudyLinks({ studyId, edits, origin, titled = true }: { studyId: string; edits: boolean; origin: string; titled?: boolean }) {
  const t = useTranslations('studies.links');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const toast = useToast();
  const queries = useQueryClient();
  const links = useQuery({ queryKey: ['study-links', studyId], queryFn: () => listStudyLinks(browserSupabase(), studyId) });
  const [making, setMaking] = useState(false);
  const [cap, setCap] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => queries.invalidateQueries({ queryKey: ['study-links', studyId] });

  async function make(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const link = await createStudyLink(browserSupabase(), studyId, /^\d+$/.test(cap) ? Number(cap) : null);
      setMade(`${origin}${publicTestPath(link.token)}`);
      await refresh();
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await revokeStudyLink(browserSupabase(), id);
      toast.show({ title: t('revoked') });
      await refresh();
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    }
  }

  const close = () => {
    setMaking(false);
    setMade(null);
    setCap('');
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          {titled && <SectionTitle>{t('title')}</SectionTitle>}
          <p className="max-w-[64ch] text-sm text-muted">{t('lead')}</p>
        </div>
        {edits && (
          <Button variant="secondary" onClick={() => setMaking(true)}>
            {t('create')}
          </Button>
        )}
      </div>
      {(links.data ?? []).length === 0 ? (
        <p className="text-sm text-muted">{t('empty')}</p>
      ) : (
        <Table label={t('title')}>
          <THead>
            <TR>
              <TH>{t('link')}</TH>
              <TH numeric>{t('visitors')}</TH>
              <TH>{t('cap')}</TH>
              <TH>
                <span className="sr-only">{t('actions')}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {(links.data ?? []).map((link) => (
              <TR key={link.id} className={link.revokedAt ? 'text-muted' : undefined}>
                <TD className="font-mono">{t('prefix', { prefix: link.prefix })}</TD>
                <TD numeric>{format.number(link.visitors)}</TD>
                <TD className="text-muted">{link.revokedAt ? t('revokedOn', { date: format.dateTime(new Date(link.revokedAt), { dateStyle: 'medium' }) }) : link.cap === null ? t('noCap') : t('capOf', { cap: link.cap })}</TD>
                <TD className="text-right">
                  {edits && link.revokedAt === null && (
                    <Button variant="ghost" size="sm" onClick={() => void revoke(link.id)}>
                      {t('revoke')}
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog
        open={making}
        onClose={close}
        closeLabel={tCommon('close')}
        title={made ? t('madeTitle') : t('create')}
        description={made ? t('madeLead') : t('createLead')}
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
              <Button type="submit" form="study-link-create" variant="primary" loading={busy}>
                {t('create')}
              </Button>
            </>
          )
        }
      >
        {made ? (
          <CodeBlock code={made} label={t('link')} copyLabel={t('copy')} onCopied={() => toast.show({ title: t('copied') })} />
        ) : (
          <form id="study-link-create" method="post" onSubmit={make}>
            <Field label={t('capLabel')} hint={t('capHint')}>
              <Input inputMode="numeric" value={cap} onChange={(event) => setCap(event.target.value.replace(/\D/g, '').slice(0, 5))} />
            </Field>
          </form>
        )}
      </Dialog>
    </section>
  );
}
