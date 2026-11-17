import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { LOCALE_COOKIE, resolveLocale } from '@hakemli/core';

/**
 * Which language a request is answered in, and its messages. There is no locale in the URL: Turkish unless the
 * language cookie names another locale we ship (docs/engineering/conventions.md, "Text and i18n").
 */
export default getRequestConfig(async () => {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
    // Dates are shown in Türkiye's time whatever the server's clock zone is.
    timeZone: 'Europe/Istanbul',
  };
});
