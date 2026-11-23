import { describe, expect, it } from 'vitest';
import { THEME_COOKIE, parseTheme, themeCookie } from '../theme';

describe('parseTheme', () => {
  it('reads the two themes and nothing else', () => {
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    for (const value of [undefined, null, '', 'system', 'Dark', 'dark ', 'sepia', 'light"><script>']) expect(parseTheme(value)).toBeNull();
  });
});

describe('themeCookie', () => {
  it('keeps a choice for a year, for the whole site, and never crosses to another one', () => {
    expect(themeCookie('dark', { secure: true })).toBe(`${THEME_COOKIE}=dark; Path=/; SameSite=Lax; Secure; Max-Age=31536000`);
    expect(themeCookie('light', { secure: false })).toBe(`${THEME_COOKIE}=light; Path=/; SameSite=Lax; Max-Age=31536000`);
  });

  it('forgets the choice when the system is to decide', () => {
    expect(themeCookie('system', { secure: true })).toBe(`${THEME_COOKIE}=; Path=/; SameSite=Lax; Secure; Max-Age=0`);
  });
});
