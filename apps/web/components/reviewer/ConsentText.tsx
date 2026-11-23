'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { isDraftConsent, type ConsentKind } from '@hakemli/core';
import { Badge } from '@hakemli/ui';

/**
 * One of the texts a reviewer accepts, in its current version: its title, a line of what it says, and the whole text
 * one click away. A draft says so (D-046). `children` is what to do about it: a box to tick, or the state of the
 * person's acceptance.
 */
export function ConsentText({ kind, version, children }: { kind: ConsentKind; version: string; children?: ReactNode }) {
  const t = useTranslations('reviewer.consent');
  return (
    <div className="flex flex-col gap-3 border-t border-line py-4 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-ink">{t(`${kind}.title`)}</h3>
          {isDraftConsent(version) && <Badge tone="new">{t('draft')}</Badge>}
        </div>
        <p className="text-[0.8125rem] text-muted">{t(`${kind}.summary`)}</p>
      </div>
      <details className="group">
        <summary className="w-fit cursor-pointer text-[0.8125rem] text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">{t('readFull')}</summary>
        <div className="mt-3 flex max-w-[65ch] flex-col gap-3 rounded-lg bg-fill p-4 text-[0.8125rem] leading-relaxed text-ink">
          {t(`${kind}.body`)
            .split('\n\n')
            .map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
        </div>
      </details>
      {children}
    </div>
  );
}
