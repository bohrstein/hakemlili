'use client';

import { useTranslations } from 'next-intl';
import type { ConnectionCheck } from '@hakemli/db';
import { Status } from '@hakemli/ui';

/** Whether a connection works, as its last check said: a dot and a word (green, red, or grey when never checked). */
export function ConnectionStatus({ check, className }: { check: ConnectionCheck | null; className?: string }) {
  const t = useTranslations('connections.status');
  if (!check) return <Status className={className}>{t('unchecked')}</Status>;
  return (
    <Status tone={check.ok ? 'good' : 'bad'} className={className}>
      {check.ok ? t('ok') : t('failed')}
    </Status>
  );
}
