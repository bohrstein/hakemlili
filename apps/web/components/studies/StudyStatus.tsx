'use client';

import { useTranslations } from 'next-intl';
import type { StudyStatus as Status } from '@hakemli/db';
import { Status as State, type StatusTone } from '@hakemli/ui';

const TONE: Record<Status, StatusTone> = { draft: 'neutral', published: 'good', paused: 'warn', closed: 'neutral' };

/** Where a study is in its life (docs/product/studies.md, "Lifecycle"), as a dot and a word (D-051): running is green, paused amber. */
export function StudyStatus({ status, className }: { status: Status; className?: string }) {
  const t = useTranslations('studies.status');
  return <State tone={TONE[status]} className={className}>{t(status)}</State>;
}
