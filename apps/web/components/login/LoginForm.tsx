'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Field, Input } from '@hakemli/ui';
import { AUTH_CONFIGURED, TURNSTILE_SITE_KEY } from '@/lib/env';
import { CODE_LENGTH, RESEND_SECONDS, looksLikeEmail, normaliseEmail, onlyDigits, requestOutcome, verifyOutcome } from '@/lib/login';
import { REVIEWER_SIGN_IN } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { Turnstile, type TurnstileHandle } from './Turnstile';

type Problem = 'invalidEmail' | 'badCode' | 'rate' | 'captcha' | 'unavailable';

// Key names are the same in every language.
const ENTER_KEY = 'Enter';

/**
 * Sign-in in two steps: ask for a code, enter the code. The page says the same thing for an invited and an uninvited
 * address, so it cannot be used to find out who has access (docs/product/surfaces.md, "Sign-in").
 *
 * `door: 'reviewer'` is the reviewer app's door (D-046): the request asks the database for a reviewer account, which it
 * opens for any address while reviewer sign-up is open. The console's door stays by invitation.
 */
export function LoginForm({ next, unavailable, door = 'console', keep = false }: { next: string | null; unavailable: boolean; door?: 'console' | 'reviewer'; keep?: boolean }) {
  const t = useTranslations('login');
  const r = useTranslations('reviewer.signIn');
  const reviewer = door === 'reviewer';
  // `keep`: an anonymous session of a public test takes this address and stays the same person, with its answers
  // (D-046). The code then confirms the address change instead of signing in.
  const keeps = reviewer && keep;
  const locale = useLocale();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(unavailable ? 'unavailable' : null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const turnstile = useRef<TurnstileHandle>(null);
  const onToken = useCallback((token: string | null) => setCaptcha(token), []);

  const needsCaptcha = TURNSTILE_SITE_KEY !== '';
  const captchaPending = needsCaptcha && captcha === null;

  // Counts down to the moment a new code may be asked for.
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function requestCode(address: string): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    const { error } = keeps
      ? await browserSupabase().auth.updateUser({ email: address })
      : await browserSupabase().auth.signInWithOtp({
          email: address,
          options: { shouldCreateUser: true, ...(reviewer ? { data: { door: 'reviewer' } } : {}), ...(captcha ? { captchaToken: captcha } : {}) },
        });
    turnstile.current?.reset();
    setBusy(false);
    const outcome = requestOutcome(error);
    if (outcome !== 'sent') {
      setProblem(outcome);
      return false;
    }
    setWait(RESEND_SECONDS);
    return true;
  }

  async function submitEmail(event: FormEvent) {
    event.preventDefault();
    const address = normaliseEmail(email);
    if (!looksLikeEmail(address)) {
      setProblem('invalidEmail');
      return;
    }
    setEmail(address);
    if (await requestCode(address)) {
      setCode('');
      setStep('code');
    }
  }

  async function verify(digits: string) {
    if (digits.length !== CODE_LENGTH || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await browserSupabase().auth.verifyOtp({ email, token: digits, type: keeps ? 'email_change' : 'email' });
    const outcome = verifyOutcome(error);
    if (outcome === 'ok') {
      // A full page load, so the server sees the new session and can turn invitations into memberships.
      window.location.assign(next ? `/auth/complete?next=${encodeURIComponent(next)}` : '/auth/complete');
      return;
    }
    setBusy(false);
    setCode('');
    setProblem(outcome);
  }

  const alert = problem && (
    <p role="alert" className="text-[0.8125rem] text-bad">
      {t(`problems.${problem}`)}
    </p>
  );

  if (step === 'code') {
    return (
      // Its own key: the step is a new form, so the code field mounts fresh and takes focus.
      <form
        key="code"
        method="post"
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void verify(code);
        }}
      >
        <div className="flex flex-col gap-3">
          <h1 className="type-title text-ink">{t('codeTitle')}</h1>
          <p className="text-base text-muted">{reviewer ? r('codeLead', { email }) : t('codeLead', { email })}</p>
        </div>
        <Field label={t('code')}>
          <Input
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern={`[0-9]{${CODE_LENGTH}}`}
            maxLength={CODE_LENGTH}
            required
            value={code}
            disabled={busy}
            onChange={(event) => {
              const digits = onlyDigits(event.target.value);
              setCode(digits);
              // The last digit is the answer: no second key to press.
              if (digits.length === CODE_LENGTH) void verify(digits);
            }}
            className="h-14 font-mono text-2xl tracking-[0.35em] sm:text-2xl"
          />
        </Field>
        {alert}
        <Button type="submit" variant="primary" kbd={ENTER_KEY} loading={busy} disabled={code.length !== CODE_LENGTH} className="w-full justify-between">
          {t('verify')}
        </Button>
        {needsCaptcha && <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} locale={locale} onToken={onToken} />}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Button variant="ghost" size="sm" disabled={busy || wait > 0 || captchaPending} onClick={() => void requestCode(email)}>
            {wait > 0 ? t('resendIn', { seconds: wait }) : t('resend')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setStep('email');
              setProblem(null);
              setCode('');
            }}
          >
            {t('changeEmail')}
          </Button>
        </div>
      </form>
    );
  }

  return (
    // `post`: if the form is sent before the page has woken up, the address must not end up in the URL.
    <form key="email" method="post" className="flex flex-col gap-6" onSubmit={submitEmail} noValidate>
      <div className="flex flex-col gap-3">
        <h1 className="type-title text-ink">{keeps ? r('keepTitle') : reviewer ? r('title') : t('title')}</h1>
        <p className="text-base text-muted">{keeps ? r('keepLead') : reviewer ? r('lead') : t('lead')}</p>
      </div>
      <Field label={t('email')} error={problem === 'invalidEmail' ? t('problems.invalidEmail') : undefined}>
        <Input type="email" name="email" autoComplete="email" autoFocus required value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      {problem !== 'invalidEmail' && alert}
      {!AUTH_CONFIGURED && <p className="text-[0.8125rem] text-muted">{t('problems.notConfigured')}</p>}
      {needsCaptcha && <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} locale={locale} onToken={onToken} />}
      <div className="flex flex-col gap-3">
        <Button type="submit" variant="primary" kbd={ENTER_KEY} loading={busy} disabled={!AUTH_CONFIGURED || captchaPending} className="w-full justify-between">
          {t('send')}
        </Button>
        <p aria-live="polite" className="text-[0.8125rem] text-muted">
          {captchaPending && AUTH_CONFIGURED ? t('captchaWaiting') : reviewer ? r('note') : t('invitedOnly')}
        </p>
        {!reviewer && (
          <Link href={REVIEWER_SIGN_IN} className="w-fit text-[0.8125rem] text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
            {t('reviewerDoor')}
          </Link>
        )}
      </div>
    </form>
  );
}
