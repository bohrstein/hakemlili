'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { CONSENT_KINDS, provinceName, type ConsentKind, type Profile } from '@hakemli/core';
import { DbError, acceptConsent, requestDeletion, saveProfile, withdrawConsent, type ReviewerProfile } from '@hakemli/db';
import { Button, Card, Dialog, SectionTitle, buttonClass, useToast } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { ConsentText } from './ConsentText';
import { ProfileForm } from './ProfileForm';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');

/**
 * A reviewer's own data (D-046): the profile, read or changed; each text, accepted or not, and the way to withdraw it;
 * a copy of what we keep; and the request to delete the account.
 */
export function ProfileSettings({ email, data }: { email: string | null; data: ReviewerProfile }) {
  const t = useTranslations('reviewer');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [withdrawing, setWithdrawing] = useState<ConsentKind | null>(null);
  const [deleting, setDeleting] = useState(false);

  const live = (kind: ConsentKind) => data.consents.find((c) => c.kind === kind && c.version === data.current[kind] && c.withdrawnAt === null) ?? null;
  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await work();
      toast.show({ title: done });
      router.refresh();
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  // Everything we keep that is the person's own: their address, profile and acceptances. Made here from what the page
  // already holds, so nothing is sent anywhere.
  function download() {
    const copy = { email, profile: data.profile, consents: data.consents, deleteRequested: data.deleteRequested };
    const url = URL.createObjectURL(new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hakemli-verilerim.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  const rows: { label: string; value: string }[] = data.profile
    ? [
        { label: t('profileForm.birthYear'), value: String(data.profile.birthYear) },
        { label: t('profileForm.gender'), value: t(`genders.${data.profile.gender}`) },
        { label: t('profileForm.city'), value: provinceName(data.profile.city) ?? data.profile.city },
        { label: t('profileForm.education'), value: t(`education.${data.profile.education}`) },
        { label: t('profileForm.occupation'), value: t(`occupations.${data.profile.occupation}`) },
      ]
    : [];

  return (
    <div className="flex flex-col gap-10">
      <p className={data.ready ? 'text-sm text-ink' : 'text-sm text-muted'}>{data.ready ? t('profile.ready') : t('profile.notReady')}</p>

      <section className="flex flex-col gap-3">
        <SectionTitle>{t('profile.details')}</SectionTitle>
        <Card className="flex flex-col gap-5 p-5">
          {!data.profile && !editing ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-muted">{t('profile.notGiven')}</p>
              <Link href={reviewerPath('basla')} className={buttonClass({ variant: 'primary' })}>
                {t('profile.complete')}
              </Link>
            </div>
          ) : editing ? (
            <>
              <ProfileForm
                id={formId}
                initial={data.profile}
                disabled={busy}
                onValid={(profile: Profile) =>
                  void run(() => saveProfile(browserSupabase(), profile), t('profile.saved')).then(() => setEditing(false))
                }
              />
              <div className="flex gap-2">
                <Button type="submit" form={formId} variant="primary" loading={busy}>
                  {t('profile.save')}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
                  {tCommon('cancel')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                {rows.map((row) => (
                  <div key={row.label} className="flex flex-col gap-0.5">
                    <dt className="text-[0.8125rem] text-muted">{row.label}</dt>
                    <dd className="text-sm text-ink">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <Button variant="secondary" className="w-fit" onClick={() => setEditing(true)}>
                {t('profile.edit')}
              </Button>
            </>
          )}
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>{t('profile.consentsTitle')}</SectionTitle>
        <Card className="p-5">
          {CONSENT_KINDS.map((kind) => {
            const accepted = live(kind);
            return (
              <ConsentText key={kind} kind={kind} version={data.current[kind]}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[0.8125rem] text-muted">{accepted ? t('profile.acceptedOn', { date: day(accepted.acceptedAt) }) : t('profile.missing')}</span>
                  {accepted ? (
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setWithdrawing(kind)}>
                      {t('profile.withdraw')}
                    </Button>
                  ) : (
                    <Button variant="secondary" size="sm" loading={busy} onClick={() => void run(() => acceptConsent(browserSupabase(), kind, data.current[kind]), t('profile.saved'))}>
                      {t('profile.acceptAgain')}
                    </Button>
                  )}
                </div>
              </ConsentText>
            );
          })}
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>{t('profile.dataTitle')}</SectionTitle>
        <Card className="flex flex-col gap-4 p-5">
          <p className="max-w-[56ch] text-sm text-muted">{t('profile.dataLead')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={download}>
              {t('profile.download')}
            </Button>
            {data.deleteRequested ? (
              <span className="inline-flex items-center text-sm text-muted">{t('profile.deleteRequested')}</span>
            ) : (
              <Button variant="ghost" disabled={busy} onClick={() => setDeleting(true)}>
                {t('profile.deleteAsk')}
              </Button>
            )}
          </div>
        </Card>
      </section>

      <Dialog
        open={withdrawing !== null}
        onClose={() => setWithdrawing(null)}
        closeLabel={tCommon('close')}
        title={withdrawing ? t('profile.withdrawTitle', { title: t(`consent.${withdrawing}.title`) }) : ''}
        description={withdrawing === 'demographics' ? t('profile.withdrawBodyDemographics') : t('profile.withdrawBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setWithdrawing(null)}>
              {tCommon('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                const kind = withdrawing;
                setWithdrawing(null);
                if (kind) void run(() => withdrawConsent(browserSupabase(), kind), t('profile.withdrawn'));
              }}
            >
              {t('profile.withdraw')}
            </Button>
          </>
        }
      />
      <Dialog
        open={deleting}
        onClose={() => setDeleting(false)}
        closeLabel={tCommon('close')}
        title={t('profile.deleteTitle')}
        description={t('profile.deleteBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              {tCommon('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                setDeleting(false);
                void run(() => requestDeletion(browserSupabase()), t('profile.deleteRequested'));
              }}
            >
              {t('profile.deleteConfirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}
