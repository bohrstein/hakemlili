'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';

/**
 * The pages of a published study, as tabs across the top (docs/design/direction.md, "Console: results"): what the study
 * is, and its results. The current one carries the marker. A draft has nothing to show here yet.
 */
export function StudyTabs({ org, study, current }: { org: string; study: string; current: 'overview' | 'results' }) {
  const t = useTranslations('studies.tabs');
  const tabs = [
    { key: 'overview' as const, href: orgPath(org, 'studies', study) },
    { key: 'results' as const, href: orgPath(org, 'studies', study, 'results') },
  ];
  return (
    <nav aria-label={t('label')} className="flex gap-1 border-b border-line">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? 'page' : undefined}
          className={cn('relative inline-flex h-10 items-center rounded-md px-2 text-sm transition-colors duration-100', tab.key === current ? 'font-medium text-ink' : 'text-muted hover:text-ink')}
        >
          {t(tab.key)}
          <span aria-hidden className={cn('absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-mark transition-transform duration-200', tab.key === current ? 'scale-x-100' : 'scale-x-0')} />
        </Link>
      ))}
    </nav>
  );
}
