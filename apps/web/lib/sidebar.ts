/**
 * What the sidebar remembers (D-051): whether it is a narrow rail, and which groups the person opened. It is kept in a
 * cookie, so the server paints the first page already in that state and nothing jumps. The value is two things and
 * nothing about the person: `e` or `c` (expanded or collapsed), then `:` and the open group ids joined by `.`,
 * for example `c:data.settings`. Anything that does not fit is no choice.
 */
export const SIDEBAR_COOKIE = 'hk_sidebar';

export type SidebarState = { collapsed: boolean; groups: readonly string[] };

export const DEFAULT_SIDEBAR: SidebarState = { collapsed: false, groups: [] };

const MAX_GROUPS = 6;
const VALUE = /^([ec])(?::([a-z]{1,12}(?:\.[a-z]{1,12})*))?$/;

/** A stored value as a state; the default when it is missing or malformed. Duplicates drop, and at most six groups count. */
export function parseSidebar(value: string | null | undefined): SidebarState {
  const match = value ? VALUE.exec(value) : null;
  if (!match) return DEFAULT_SIDEBAR;
  const groups = [...new Set((match[2] ?? '').split('.').filter(Boolean))].slice(0, MAX_GROUPS);
  return { collapsed: match[1] === 'c', groups };
}

/** A state as the cookie's value (the inverse of `parseSidebar` for any state it can read). */
export function serializeSidebar(state: SidebarState): string {
  const groups = [...new Set(state.groups)].filter((group) => /^[a-z]{1,12}$/.test(group)).slice(0, MAX_GROUPS);
  return `${state.collapsed ? 'c' : 'e'}${groups.length ? `:${groups.join('.')}` : ''}`;
}

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The whole `Set-Cookie`-style string for `document.cookie`: a year, the whole site. */
export function sidebarCookie(state: SidebarState, { secure }: { secure: boolean }): string {
  return `${SIDEBAR_COOKIE}=${serializeSidebar(state)}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}; Max-Age=${YEAR_SECONDS}`;
}
