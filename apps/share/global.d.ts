import type { Locale } from '@hakemli/core';
import type messages from './messages/tr.json';

// Message keys and the locale are checked by the compiler: a mistyped key in `t('...')` fails `pnpm check`.
declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
