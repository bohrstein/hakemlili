'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ToastProvider } from '@hakemli/ui';

/** What every console page stands on: one cache of what was read from the database, and the toasts. */
export function ConsoleProviders({ children }: { children: ReactNode }) {
  const t = useTranslations('console.toast');
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // The database is asked again when a write says so, not every time a window gets focus.
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <ToastProvider label={t('region')} dismissLabel={t('dismiss')}>
        {children}
      </ToastProvider>
    </QueryClientProvider>
  );
}
