/**
 * The languages of the interface. Turkish is first and complete; English keys exist from day one
 * (docs/engineering/conventions.md, "Text and i18n").
 */
export const LOCALES = ['tr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'tr';

/** The cookie a language switcher writes. Both apps read it, so the name lives here. */
export const LOCALE_COOKIE = 'hakemli_locale';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** The locale a request is answered in: the wanted one when we have it, Turkish otherwise. */
export function resolveLocale(wanted: string | null | undefined): Locale {
  return isLocale(wanted) ? wanted : DEFAULT_LOCALE;
}
