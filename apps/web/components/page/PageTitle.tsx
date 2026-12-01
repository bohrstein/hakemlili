import { useTranslations } from 'next-intl';
import { InfoPopover, cn } from '@hakemli/ui';
import type { ReactNode } from 'react';

/**
 * The title of a console page, with the info bubble that says what the page is for. Every page title has one: the words
 * that used to sit as a paragraph under the title live in the bubble, so the page starts with its work.
 */
export function PageTitle({ title, info, className }: { title: string; info: ReactNode; className?: string }) {
  const tCommon = useTranslations('common');
  return (
    <div className="flex min-w-0 items-center gap-2">
      <h1 className={cn('type-title min-w-0 break-words text-ink', className)}>{title}</h1>
      <InfoPopover label={tCommon('info')}>
        <p className="text-sm text-muted">{info}</p>
      </InfoPopover>
    </div>
  );
}
