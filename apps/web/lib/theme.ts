/**
 * The theme a person picks for themselves (docs/engineering/conventions.md, "UI"): the system's preference unless they
 * say otherwise in the account menu. The choice is kept in a cookie, so the server writes `data-theme` on the page
 * before it is painted and nothing flashes. It holds one of two words and nothing about the person.
 */
export const THEME_COOKIE = 'hk_theme';

export type ThemeChoice = 'system' | 'light' | 'dark';

/** A stored or written theme: `light` or `dark`. Anything else is no choice, which means the system decides. */
export function parseTheme(value: string | null | undefined): 'light' | 'dark' | null {
  return value === 'light' || value === 'dark' ? value : null;
}

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The cookie that keeps a choice for a year. Choosing the system forgets it. */
export function themeCookie(choice: ThemeChoice, { secure }: { secure: boolean }): string {
  const flags = `Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
  return choice === 'system' ? `${THEME_COOKIE}=; ${flags}; Max-Age=0` : `${THEME_COOKIE}=${choice}; ${flags}; Max-Age=${YEAR_SECONDS}`;
}
