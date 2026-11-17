'use client';

import { useTranslations } from 'next-intl';
import type { StudyStatus as Status } from '@hakemli/db';
import { cn } from '@hakemli/ui';

/** Where a study is in its life (docs/product/studies.md, "Lifecycle"), as a word. Only a running study is in ink. */
export function StudyStatus({ status, className }: { status: Status; className?: string }) {
  const t = useTranslations('studies.status');
  return <span className={cn(status === 'published' ? 'font-medium text-ink' : 'text-muted', className)}>{t(status)}</span>;
}
