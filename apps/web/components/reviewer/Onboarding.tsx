'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { CONSENT_KINDS, type ConsentKind, type Profile } from '@hakemli/core';
import { DbError, acceptConsent, saveProfile, type ReviewerProfile } from '@hakemli/db';
import { Button, Card, SectionTitle, useToast } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { ConsentText } from './ConsentText';
import { ProfileForm } from './ProfileForm';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');

/**
 * Before the first task (D-046): the three texts, each ticked, then the profile. The texts are accepted first, because
 * the database keeps no profile without the consent to it.
 */
export function Onboarding({ initial }: { initial: ReviewerProfile }) {
  const t = useTranslations('reviewer');
  const tError = useTranslations('errors');
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [ticked, setTicked] = useState<Record<ConsentKind, boolean>>({ terms: false, privacy: false, demographics: false });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(profile: Profile) {
    if (CONSENT_KINDS.some((kind) => !ticked[kind])) {
      setProblem(t('onboarding.mustAccept'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const supabase = browserSupabase();
      for (const kind of CONSENT_KINDS) await acceptConsent(supabase, kind, initial.current[kind]);
      await saveProfile(supabase, profile);
      toast.show({ title: t('onboarding.saved') });
      router.replace(reviewerPath());
      router.refresh();
    } catch (error) {
      setProblem(tError(codeOf(error)));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('onboarding.title')}</h1>
        <p className="max-w-[56ch] text-sm text-muted">{t('onboarding.lead')}</p>
      </header>
      <section className="flex flex-col gap-3">
        <SectionTitle>{t('onboarding.textsTitle')}</SectionTitle>
        <Card className="p-5">
          {CONSENT_KINDS.map((kind) => (
            <ConsentText key={kind} kind={kind} version={initial.current[kind]}>
              <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="size-5 accent-mark"
                  // Three boxes with the same words: the name says which text each one accepts.
                  aria-label={t('consent.acceptOf', { title: t(`consent.${kind}.title`) })}
                  checked={ticked[kind]}
                  disabled={busy}
                  onChange={(event) => {
                    setTicked((now) => ({ ...now, [kind]: event.target.checked }));
                    setProblem(null);
                  }}
                />
                {t('consent.accept')}
              </label>
            </ConsentText>
          ))}
        </Card>
      </section>
      <section className="flex flex-col gap-3">
        <SectionTitle>{t('onboarding.profileTitle')}</SectionTitle>
        <Card className="p-5">
          <ProfileForm id={formId} initial={initial.profile} disabled={busy} onValid={(profile) => void save(profile)} />
        </Card>
      </section>
      <div className="flex flex-col gap-3">
        {problem && (
          <p role="alert" className="text-[0.8125rem] text-bad">
            {problem}
          </p>
        )}
        <Button type="submit" form={formId} variant="primary" loading={busy} className="w-full sm:w-fit">
          {t('onboarding.submit')}
        </Button>
      </div>
    </div>
  );
}
