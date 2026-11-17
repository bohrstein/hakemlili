'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { Membership } from '@hakemli/db';
import { Brand, cn } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { OrgSwitcher } from './OrgSwitcher';
import { UserMenu } from './UserMenu';

/** A section of the console. One appears here when its pages exist (docs/product/surfaces.md, "Console navigation"). */
const SECTIONS = [
  { key: 'data', segment: 'data' },
  { key: 'studies', segment: 'studies' },
  { key: 'reports', segment: 'reports' },
  { key: 'settings', segment: 'settings' },
] as const;

function NavLink({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'relative inline-flex h-10 shrink-0 items-center rounded-md px-2 text-sm whitespace-nowrap transition-colors duration-100 focus-visible:-outline-offset-2 focus-visible:shadow-none',
        current ? 'font-medium text-ink' : 'text-muted hover:text-ink',
      )}
    >
      {children}
      {/* The marker: where you are. */}
      <span aria-hidden className={cn('absolute inset-x-2 bottom-1 h-[3px] origin-left rounded-full bg-mark transition-transform duration-200 ease-out', current ? 'scale-x-100' : 'scale-x-0')} />
    </Link>
  );
}

/**
 * The frame of every console page: the mark, the organization, the sections on one line across the top, and the
 * person. Navigation is across the top, not down the side, so tables and results get the full width
 * (docs/design/direction.md).
 */
export function ConsoleFrame({ org, orgs, email, children }: { org: Membership; orgs: readonly Membership[]; email: string | null; children: ReactNode }) {
  const t = useTranslations('console');
  const pathname = usePathname();
  const home = orgPath(org.slug);

  const sections = (
    <>
      {SECTIONS.map((section) => {
        const href = orgPath(org.slug, section.segment);
        return (
          <NavLink key={section.key} href={href} current={pathname === href || pathname.startsWith(`${href}/`)}>
            {t(`nav.${section.key}`)}
          </NavLink>
        );
      })}
    </>
  );

  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-30 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">
        {t('skip')}
      </a>
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur-sm">
        <div className="flex h-16 items-center gap-3 px-4 sm:gap-5 sm:px-8">
          <Link href={home} className="shrink-0 rounded-md">
            <Brand />
          </Link>
          <OrgSwitcher orgs={orgs} current={org} />
          <nav aria-label={t('nav.label')} className="hidden items-center gap-1 md:flex">
            {sections}
          </nav>
          <div className="ml-auto">
            <UserMenu email={email} />
          </div>
        </div>
        {/* On a phone the sections get a line of their own, which scrolls sideways when they outgrow it. */}
        <nav aria-label={t('nav.label')} className="flex gap-1 overflow-x-auto px-2 pb-1 [scrollbar-width:none] md:hidden">
          {sections}
        </nav>
      </header>
      <main id="content" className="mx-auto w-full max-w-6xl px-4 pt-10 pb-24 sm:px-8">
        {children}
      </main>
    </div>
  );
}
