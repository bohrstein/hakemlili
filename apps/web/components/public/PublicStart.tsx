'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { AGE_BANDS, GENDERS, type AgeBand, type Gender } from '@hakemli/core';
import { DbError, openLink, setLinkTraits, type LinkPeek } from '@hakemli/db';
import { Button, Card, Field, Select } from '@hakemli/ui';
import { Turnstile } from '@/components/login/Turnstile';
import { TURNSTILE_SITE_KEY } from '@/lib/env';
import { REVIEWER_SIGN_IN, deskPath, publicTestPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

/**
 * The start of a public test (D-046): what it is and how long it takes, then the way in with an account or without
 * one. Without one the visitor becomes an anonymous session, may say an age range and a gender, and is never paid.
 */
export function PublicStart({ token, study, session }: { token: string; study: LinkPeek; session: 'none' | 'anonymous' | 'account' }) {
  const t = useTranslations('publicTest');
  const tReviewer = useTranslations('reviewer');
  const tError = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [age, setAge] = useState<AgeBand | ''>('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const onToken = useCallback((value: string | null) => setCaptcha(value), []);
  const needsCaptcha = session === 'none' && TURNSTILE_SITE_KEY !== '';

  const fail = (error: unknown) => {
    setProblem(error instanceof DbError && error.code === 'not_found' ? t('gone') : tError(error instanceof DbError ? error.code : 'unavailable'));
    setBusy(false);
  };

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      const supabase = browserSupabase();
      if (session === 'none') {
        const { error } = await supabase.auth.signInAnonymously(captcha ? { options: { captchaToken: captcha } } : undefined);
        if (error) throw new DbError('unavailable');
      }
      const opened = await openLink(supabase, token);
      if (opened.anonymous && !opened.traits) {
        setAsking(true);
        setBusy(false);
        return;
      }
      router.push(deskPath(opened.study, 'q'));
    } catch (error) {
      fail(error);
    }
  }

  async function traits(skip: boolean) {
    setBusy(true);
    try {
      if (!skip) await setLinkTraits(browserSupabase(), study.study, { age: age || null, gender: gender || null });
      router.push(deskPath(study.study, 'q'));
    } catch (error) {
      fail(error);
    }
  }

  const minutes = study.secondsPerTask !== null && study.tasks !== null ? Math.max(1, Math.round((study.secondsPerTask * Math.min(study.tasks, study.cap ?? study.tasks)) / 60)) : null;

  if (asking) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h1 className="type-title text-ink">{t('traitsTitle')}</h1>
          <p className="text-base text-muted">{t('traitsLead')}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('age')}>
            <Select value={age} disabled={busy} onChange={(event) => setAge(event.target.value as AgeBand | '')}>
              <option value="">{t('preferNot')}</option>
              {AGE_BANDS.map((band) => (
                <option key={band} value={band}>
                  {band}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('gender')}>
            <Select value={gender} disabled={busy} onChange={(event) => setGender(event.target.value as Gender | '')}>
              <option value="">{t('preferNot')}</option>
              {GENDERS.filter((code) => code !== 'undisclosed').map((code) => (
                <option key={code} value={code}>
                  {tReviewer(`genders.${code}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {problem && (
          <p role="alert" className="text-[0.8125rem] text-bad">
            {problem}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="primary" loading={busy} className="w-full justify-center sm:w-auto" onClick={() => void traits(false)}>
            {t('continue')}
          </Button>
          <Button variant="ghost" disabled={busy} className="w-full justify-center sm:w-auto" onClick={() => void traits(true)}>
            {t('skip')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <p className="text-[0.8125rem] text-muted">{t('from', { org: study.org })}</p>
        <h1 className="type-title break-words text-ink">{study.name}</h1>
        <p className="text-base text-muted">{minutes !== null ? t('leadTimed', { minutes }) : t('lead')}</p>
      </div>
      <Card className="flex flex-col gap-2 p-4 text-[0.8125rem] text-muted">
        <p>{t('adult')}</p>
        {session !== 'account' && <p>{t('noAccountNote')}</p>}
      </Card>
      {needsCaptcha && <Turnstile siteKey={TURNSTILE_SITE_KEY} locale={locale} onToken={onToken} />}
      {problem && (
        <p role="alert" className="text-[0.8125rem] text-bad">
          {problem}
        </p>
      )}
      <div className="flex flex-col gap-3">
        <Button variant="primary" loading={busy} disabled={needsCaptcha && captcha === null} className="w-full justify-center" onClick={() => void start()}>
          {session === 'none' ? t('startWithout') : t('start')}
        </Button>
        {session !== 'account' && (
          <Link href={`${REVIEWER_SIGN_IN}?next=${encodeURIComponent(publicTestPath(token))}`} className="w-fit text-[0.8125rem] text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
            {t('withAccount')}
          </Link>
        )}
      </div>
    </div>
  );
}
