'use client';

import { useTranslations } from 'next-intl';
import type { ConnectionCheck } from '@hakemli/db';
import { CheckCircleIcon, WarningCircleIcon, cn } from '@hakemli/ui';

/** Whether a connection works, as its last check said: a word, and a glyph for the two outcomes. */
export function ConnectionStatus({ check, className }: { check: ConnectionCheck | null; className?: string }) {
  const t = useTranslations('connections.status');
  if (!check) return <span className={cn('text-muted', className)}>{t('unchecked')}</span>;
  const Icon = check.ok ? CheckCircleIcon : WarningCircleIcon;
  return (
    <span className={cn('inline-flex items-center gap-1.5', check.ok ? 'text-good' : 'text-bad', className)}>
      <Icon aria-hidden weight="fill" className="size-4 shrink-0" />
      {check.ok ? t('ok') : t('failed')}
    </span>
  );
}
