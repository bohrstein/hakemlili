'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Button } from '@hakemli/ui';
import { initials } from '@/lib/access';
import { ThemeChoice } from './ThemeChoice';

/**
 * Who is signed in, how the pages look to them, and the way out. The panel is the browser's own popover: Escape and a click outside close it,
 * and it sits in the top layer above everything else.
 */
export function UserMenu({ email }: { email: string | null }) {
  const t = useTranslations('console.user');
  const id = useId();
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={t('menu')}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface font-mono text-[0.6875rem] font-medium text-ink transition-colors duration-100 hover:bg-fill pointer-coarse:size-11"
      >
        {initials(email)}
      </button>
      <div
        id={id}
        popover="auto"
        className="fixed inset-auto top-[3.75rem] right-4 m-0 w-[min(18rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-2 text-ink shadow-overlay sm:right-8"
      >
        <p className="truncate px-2 pt-1.5 pb-2 text-[0.8125rem] text-muted">{email}</p>
        <ThemeChoice />
        <div aria-hidden className="mx-2 mb-1.5 border-t border-line" />
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="ghost" className="w-full justify-start px-2 text-ink">
            {t('signOut')}
          </Button>
        </form>
      </div>
    </>
  );
}
