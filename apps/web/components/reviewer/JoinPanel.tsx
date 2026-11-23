'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { DbError, joinPanel, type JoinedPanel } from '@hakemli/db';
import { Button, Card, Field, Input, buttonClass } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

/** Joining a panel with a code someone gave you (D-046). One answer for every code that opens nothing. */
export function JoinPanel({ code }: { code: string }) {
  const t = useTranslations('reviewer.join');
  const tError = useTranslations('errors');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<JoinedPanel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setProblem(null);
    try {
      setJoined(await joinPanel(browserSupabase(), code));
      router.refresh();
    } catch (error) {
      setProblem(error instanceof DbError && error.code === 'not_found' ? t('notFound') : tError(error instanceof DbError ? error.code : 'unexpected'));
    } finally {
      setBusy(false);
    }
  }

  if (joined) {
    return (
      <Card className="flex flex-col items-start gap-3 p-5">
        <h2 className="type-heading text-ink">{joined.state === 'requested' ? t('requestedTitle') : joined.state === 'removed' ? t('removedTitle') : t('joinedTitle')}</h2>
        <p className="max-w-[56ch] text-sm text-muted">
          {joined.state === 'requested' ? t('requestedBody', { panel: joined.panel, org: joined.org }) : joined.state === 'removed' ? t('removedBody') : t('joinedBody', { org: joined.org, panel: joined.panel, code: joined.code })}
        </p>
        <Link href={reviewerPath()} className={buttonClass({ variant: 'primary' })}>
          {t('toTasks')}
        </Link>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col items-start gap-4 p-5">
      <p className="text-sm text-muted">{t('lead')}</p>
      <span className="font-mono text-lg tracking-wider text-ink">{code}</span>
      {problem && (
        <p role="alert" className="text-[0.8125rem] text-bad">
          {problem}
        </p>
      )}
      <Button variant="primary" loading={busy} onClick={() => void join()}>
        {t('join')}
      </Button>
    </Card>
  );
}

/** "Do you have a code?": goes to the page that joins with it. */
export function CodeEntry() {
  const t = useTranslations('reviewer.join');
  const router = useRouter();
  const [value, setValue] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = value.trim();
    if (code) router.push(reviewerPath('katil', code));
  };
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Field label={t('codeLabel')} className="sm:flex-1">
        <Input value={value} autoComplete="off" spellCheck={false} className="font-mono uppercase" maxLength={40} onChange={(event) => setValue(event.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" disabled={value.trim() === ''}>
        {t('next')}
      </Button>
    </form>
  );
}
