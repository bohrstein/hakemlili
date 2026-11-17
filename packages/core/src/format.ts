import type { Locale } from './locale';

/**
 * Numbers, percentages and money outside a message catalog: tables, CSV previews, chart labels. Inside a message, use
 * ICU arguments instead (`{count, number}`, `{count, plural, ...}`), which follow the same locale rules.
 *
 * Money is an integer in minor units (kuruş, cent) with a currency code, and is never turned into a float on the way to
 * the screen (AGENTS.md, hard rule 6): the digits are placed as text and only then given to the formatter.
 */
const TAG: Record<Locale, string> = { tr: 'tr-TR', en: 'en-US' };

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const id = `${locale}|${JSON.stringify(options)}`;
  let found = formatters.get(id);
  if (!found) {
    found = new Intl.NumberFormat(TAG[locale], options);
    formatters.set(id, found);
  }
  return found;
}

export type NumberOptions = { minimumFractionDigits?: number; maximumFractionDigits?: number };

/** 1250.5 is `1.250,5` in Turkish and `1,250.5` in English. */
export function formatNumber(value: number, locale: Locale, options: NumberOptions = {}): string {
  return formatter(locale, { maximumFractionDigits: 2, ...options }).format(value);
}

/** A ratio between 0 and 1 as a percentage. Turkish writes the sign first: `%42`. */
export function formatPercent(ratio: number, locale: Locale, fractionDigits = 0): string {
  return formatter(locale, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(ratio);
}

/** How many digits a currency keeps after the separator: 2 for TRY and USD, 0 for JPY. */
export function minorUnitDigits(currency: string): number {
  return formatter('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** `formatMoney(125000, 'TRY', 'tr')` is `₺1.250,00`. Throws on anything that is not a whole number of minor units. */
export function formatMoney(minor: number, currency: string, locale: Locale): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError('Money is a whole number of minor units.');
  const digits = minorUnitDigits(currency);
  const text = String(Math.abs(minor)).padStart(digits + 1, '0');
  const whole = text.slice(0, text.length - digits);
  const fraction = digits > 0 ? `.${text.slice(text.length - digits)}` : '';
  const decimal = `${minor < 0 ? '-' : ''}${whole}${fraction}`;
  // A decimal string is formatted exactly; a number this size would lose its last kuruş to floating point.
  return formatter(locale, { style: 'currency', currency }).format(decimal as unknown as number);
}
