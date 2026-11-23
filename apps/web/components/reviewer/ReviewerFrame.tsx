'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Brand, ListChecksIcon, UserCircleIcon, WalletIcon, cn, type Icon } from '@hakemli/ui';
import { UserMenu } from '@/components/console/UserMenu';
import { reviewerPath } from '@/lib/paths';

/** The reviewer app's three places (docs/product/surfaces.md, "Reviewer home"). Its home is the list of tasks. */
const PLACES: readonly { key: 'tasks' | 'earnings' | 'profile'; href: string; icon: Icon }[] = [
  { key: 'tasks', href: reviewerPath(), icon: ListChecksIcon },
  { key: 'earnings', href: reviewerPath('kazanc'), icon: WalletIcon },
  { key: 'profile', href: reviewerPath('profil'), icon: UserCircleIcon },
];

const isCurrent = (pathname: string, href: string) => (href === reviewerPath() ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));

/**
 * The frame of the reviewer app: phone first (D-046). On a phone the three places sit at the bottom, within a thumb's
 * reach; from a tablet up they are pills in the header, as in the console. One reading column: a reviewer's pages are
 * lists and a few figures, never wide tables.
 */
export function ReviewerFrame({ email, member, children }: { email: string | null; member: boolean; children: ReactNode }) {
  const t = useTranslations('reviewer.frame');
  const pathname = usePathname();

  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-30 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">
        {t('skip')}
      </a>
      <header className="sticky top-0 z-20 bg-canvas/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-4 px-4 sm:px-8">
          <Link href={reviewerPath()} className="shrink-0 rounded-md">
            <Brand />
          </Link>
          <nav aria-label={t('nav.label')} className="hidden items-center gap-0.5 rounded-full bg-line/60 p-1 sm:flex">
            {PLACES.map((place) => {
              const current = isCurrent(pathname, place.href);
              return (
                <Link
                  key={place.key}
                  href={place.href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-8 items-center rounded-full px-3.5 text-sm whitespace-nowrap transition-colors duration-100 focus-visible:-outline-offset-2',
                    current ? 'bg-primary text-on-primary' : 'text-ink hover:bg-surface/70',
                  )}
                >
                  {t(`nav.${place.key}`)}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto">
            <UserMenu email={email} door="reviewer" mode={member ? { href: '/', label: t('toConsole') } : undefined} />
          </div>
        </div>
      </header>
      {/* Room at the bottom for the tab bar on a phone. */}
      <main id="content" className="mx-auto w-full max-w-3xl px-4 pt-6 pb-32 sm:px-8 sm:pt-10 sm:pb-24">
        {children}
      </main>
      <nav
        aria-label={t('nav.label')}
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-line bg-canvas/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm sm:hidden"
      >
        {PLACES.map((place) => {
          const current = isCurrent(pathname, place.href);
          const Glyph = place.icon;
          return (
            <Link
              key={place.key}
              href={place.href}
              aria-current={current ? 'page' : undefined}
              className={cn('flex min-h-16 flex-col items-center justify-center gap-1 text-[0.75rem] focus-visible:-outline-offset-4', current ? 'text-ink' : 'text-muted')}
            >
              {/* Where you are: the black pill, as on every other navigation of the product. */}
              <span className={cn('inline-flex h-7 w-12 items-center justify-center rounded-full', current && 'bg-primary text-on-primary')}>
                <Glyph aria-hidden className="size-5" weight={current ? 'fill' : 'regular'} />
              </span>
              {t(`nav.${place.key}`)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
