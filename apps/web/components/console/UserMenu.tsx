'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Button, buttonClass, cn } from '@hakemli/ui';
import { initials } from '@/lib/access';
import { rowClass } from '@/components/shell/NavTree';
import { ThemeChoice } from './ThemeChoice';

/**
 * Who is signed in, how the pages look to them, and the way out. The panel is the browser's own popover: Escape and a click outside close it,
 * and it sits in the top layer above everything else. `mode` is the one switch between the company's console and the
 * reviewer app, for a person who is both (docs/product/surfaces.md, D-046).
 */
export function UserMenu({
  email,
  mode,
  door = 'console',
  row,
}: {
  email: string | null;
  mode?: { href: string; label: string };
  door?: 'console' | 'reviewer';
  /** The person as the last row of the sidebar (D-051); the menu opens above it, or beside it in the rail. */
  row?: { collapsed: boolean };
}) {
  const t = useTranslations('console.user');
  const id = useId();
  const initial = initials(email);
  return (
    <>
      {row ? (
        <button
          type="button"
          popoverTarget={id}
          title={row.collapsed ? (email ?? t('menu')) : undefined}
          aria-label={row.collapsed ? t('menu') : undefined}
          className={rowClass({ rail: row.collapsed })}
        >
          <span aria-hidden className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-fill font-mono text-[0.625rem] text-ink">
            {initial}
          </span>
          {!row.collapsed && <span className="min-w-0 truncate">{email ?? t('menu')}</span>}
        </button>
      ) : (
      <button
        type="button"
        popoverTarget={id}
        aria-label={t('menu')}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface font-mono text-[0.6875rem] font-medium text-ink transition-colors duration-100 hover:bg-fill pointer-coarse:size-11"
      >
        {initial}
      </button>
      )}
      <div
        id={id}
        popover="auto"
        className={cn(
          'fixed inset-auto m-0 w-[min(18rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-2 text-ink shadow-overlay',
          row ? (row.collapsed ? 'bottom-2 left-14' : 'bottom-14 left-2') : 'top-16 right-4 sm:right-8',
        )}
      >
        <p className="truncate px-2 pt-1.5 pb-2 text-[0.8125rem] text-muted">{email}</p>
        <ThemeChoice />
        <div aria-hidden className="mx-2 mb-1.5 border-t border-line" />
        {mode && (
          <Link href={mode.href} className={cn(buttonClass({ variant: 'ghost' }), 'w-full justify-start px-2 text-ink')}>
            {mode.label}
          </Link>
        )}
        <form action="/auth/signout" method="post">
          {/* Where to land after: the door this person came in by. */}
          {door === 'reviewer' && <input type="hidden" name="door" value="reviewer" />}
          <Button type="submit" variant="ghost" className="w-full justify-start px-2 text-ink">
            {t('signOut')}
          </Button>
        </form>
      </div>
    </>
  );
}
