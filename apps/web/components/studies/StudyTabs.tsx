'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';

/**
 * The pages of a published study, as tabs across the top (docs/design/direction.md, "Console: results"): its results,
 * which a study opens on, and what the study is. Drawn as a section's pages are: a grey track, the current page lifted off it. A draft has nothing
 * to show here yet.
 */
export function StudyTabs({ org, study, current }: { org: string; study: string; current: 'results' | 'details' }) {
  const t = useTranslations('studies.tabs');
  const tabs = [
    { key: 'results' as const, href: orgPath(org, 'studies', study) },
    { key: 'details' as const, href: orgPath(org, 'studies', study, 'details') },
  ];
  return (
    <nav aria-label={t('label')} className="inline-flex max-w-full gap-1 self-start overflow-x-auto rounded-lg bg-fill p-1 [scrollbar-width:none]">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? 'page' : undefined}
          className={cn(
            'inline-flex h-8 shrink-0 items-center rounded-md px-3.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors duration-100 focus-visible:-outline-offset-2 pointer-coarse:min-h-11',
            tab.key === current ? 'bg-surface text-ink shadow-raised' : 'text-muted hover:text-ink',
          )}
        >
          {t(tab.key)}
        </Link>
      ))}
    </nav>
  );
}
