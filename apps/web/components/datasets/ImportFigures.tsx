'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { ImportCounts } from '@hakemli/db';
import { WarningCircleIcon, cn } from '@hakemli/ui';

const FIGURES = ['lines', 'imported', 'updated', 'rejected', 'mismatched'] as const;

/**
 * What an import did, as five numbers, and the blind-study warning when a file path names a variant
 * (docs/product/content-model.md, "Blind integrity"). Rejections and mismatches are in red only when there are some.
 */
export function ImportFigures({ counts }: { counts: ImportCounts }) {
  const t = useTranslations('datasets');
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5">
        {FIGURES.map((figure) => {
          const bad = (figure === 'rejected' || figure === 'mismatched') && counts[figure] > 0;
          return (
            <div key={figure} className="flex flex-col gap-0.5">
              <dt className="text-[0.8125rem] text-muted">{t(`counts.${figure}`)}</dt>
              <dd className={cn('font-mono text-lg tabular-nums', bad ? 'text-bad' : 'text-ink')}>{format.number(counts[figure])}</dd>
            </div>
          );
        })}
      </dl>
      {counts.blind > 0 && (
        <div role="note" className="flex gap-3 rounded-lg border border-line-strong bg-fill/60 p-4 text-sm">
          <WarningCircleIcon aria-hidden weight="fill" className="mt-0.5 size-4 shrink-0 text-bad" />
          <div className="flex flex-col gap-1">
            <p className="font-medium text-ink">{t('blind.title')}</p>
            <p className="text-muted">{t('blind.body', { count: counts.blind })}</p>
            <p className="text-muted">{t('blind.watermark')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
