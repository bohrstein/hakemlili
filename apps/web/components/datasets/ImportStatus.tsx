'use client';

import { useTranslations } from 'next-intl';
import type { ImportStatus as Status } from '@hakemli/db';
import { Status as State, type StatusTone } from '@hakemli/ui';

const TONE: Record<Status, StatusTone> = { running: 'info', done: 'good', failed: 'bad' };

/** Where an import got to: a dot and a word. Running is cyan (in progress), done green, failed red (D-051). */
export function ImportStatus({ status, className }: { status: Status; className?: string }) {
  const t = useTranslations('datasets.status');
  return (
    <State tone={TONE[status]} className={className}>
      {t(status)}
    </State>
  );
}
