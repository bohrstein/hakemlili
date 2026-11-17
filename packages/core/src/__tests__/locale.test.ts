import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, LOCALES, isLocale, resolveLocale } from '../locale';

describe('locale', () => {
  it('has Turkish first and as the default', () => {
    expect(LOCALES[0]).toBe('tr');
    expect(DEFAULT_LOCALE).toBe('tr');
  });

  it('recognises only the locales we ship', () => {
    expect(isLocale('tr')).toBe(true);
    expect(isLocale('en')).toBe(true);
    for (const value of ['TR', 'tr-TR', 'de', '', ' tr', null, undefined, 1, {}]) expect(isLocale(value)).toBe(false);
  });

  it('answers in the wanted locale when we have it', () => {
    expect(resolveLocale('en')).toBe('en');
    expect(resolveLocale('tr')).toBe('tr');
  });

  it('falls back to Turkish for anything else, including a tampered cookie', () => {
    for (const value of [undefined, null, '', 'de', 'en-US', '../../etc/passwd', '__proto__', 'constructor']) {
      expect(resolveLocale(value)).toBe('tr');
    }
  });
});
