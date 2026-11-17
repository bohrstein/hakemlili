'use client';

import { useTranslations } from 'next-intl';
import { Button, EmptyState, StandalonePage } from '@hakemli/ui';

/** What a page shows when it threw while rendering. The cause goes to the server log, never to the screen. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('error');
  return (
    <StandalonePage>
      <EmptyState
        heading={1}
        title={t('title')}
        body={t('body')}
        action={
          <Button variant="primary" onClick={reset}>
            {t('retry')}
          </Button>
        }
      />
    </StandalonePage>
  );
}
