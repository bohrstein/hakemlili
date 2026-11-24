'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Brand, cn } from '@hakemli/ui';
import { UserMenu } from '@/components/console/UserMenu';
import { opsPath } from '@/lib/paths';

const PLACES = [
  { key: 'quality', href: opsPath('kalite') },
  { key: 'panels', href: opsPath('paneller') },
] as const;

/**
 * The frame of our own staff's screens (P1B-04): a desk for a few people at a computer, so a wide column and two places,
 * as pills in the header like the console's.
 */
export function OpsFrame({ email, children }: { email: string | null; children: ReactNode }) {
  const t = useTranslations('ops.frame');
  const pathname = usePathname();
  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-30 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">
        {t('skip')}
      </a>
      <header className="sticky top-0 z-20 bg-canvas/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-8">
          <Link href={opsPath('kalite')} className="flex shrink-0 items-center gap-2.5 rounded-md">
            <Brand />
            <span className="text-sm text-muted">{t('team')}</span>
          </Link>
          <nav aria-label={t('label')} className="flex items-center gap-0.5 rounded-full bg-line/60 p-1">
            {PLACES.map((place) => {
              const current = pathname === place.href || pathname.startsWith(`${place.href}/`);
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
                  {t(place.key)}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto">
            <UserMenu email={email} mode={{ href: '/', label: t('leave') }} />
          </div>
        </div>
      </header>
      <main id="content" className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 sm:pt-10">
        {children}
      </main>
    </div>
  );
}
