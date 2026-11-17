'use client';

import { useTranslations } from 'next-intl';
import type { ImportStatus as Status } from '@hakemli/db';
import { CheckCircleIcon, WarningCircleIcon, cn } from '@hakemli/ui';

/** Where an import got to: a word, and a glyph for the two endings. Running is plain text: nothing is decided yet. */
export function ImportStatus({ status, className }: { status: Status; className?: string }) {
  const t = useTranslations('datasets.status');
  if (status === 'running') return <span className={cn('text-ink', className)}>{t('running')}</span>;
  const Icon = status === 'done' ? CheckCircleIcon : WarningCircleIcon;
  return (
    <span className={cn('inline-flex items-center gap-1.5', status === 'done' ? 'text-good' : 'text-bad', className)}>
      <Icon aria-hidden weight="fill" className="size-4 shrink-0" />
      {t(status)}
    </span>
  );
}
