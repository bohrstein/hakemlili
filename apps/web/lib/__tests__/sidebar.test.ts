import { describe, expect, it } from 'vitest';
import { DEFAULT_SIDEBAR, SIDEBAR_COOKIE, parseSidebar, serializeSidebar, sidebarCookie } from '../sidebar';

describe('parseSidebar', () => {
  it('reads expanded or collapsed, with the open groups', () => {
    expect(parseSidebar('e')).toEqual({ collapsed: false, groups: [] });
    expect(parseSidebar('c')).toEqual({ collapsed: true, groups: [] });
    expect(parseSidebar('c:data.settings')).toEqual({ collapsed: true, groups: ['data', 'settings'] });
  });

  it('drops repeats and caps the number of groups', () => {
    expect(parseSidebar('e:data.data').groups).toEqual(['data']);
    expect(parseSidebar('e:a.b.c.d.e.f.g.h').groups).toHaveLength(6);
  });

  it('takes anything malformed for no choice', () => {
    for (const value of [undefined, null, '', 'x', 'C', 'e:', 'e:Data', 'e:data..settings', 'e:data.', 'c:data settings', 'c:a1', 'e:abcdefghijklm', 'e"><script>', 'e:data;x=1'])
      expect(parseSidebar(value)).toEqual(DEFAULT_SIDEBAR);
  });
});

describe('serializeSidebar', () => {
  it('round-trips every state it can read', () => {
    for (const state of [DEFAULT_SIDEBAR, { collapsed: true, groups: [] }, { collapsed: false, groups: ['data'] }, { collapsed: true, groups: ['data', 'settings'] }])
      expect(parseSidebar(serializeSidebar(state))).toEqual(state);
  });

  it('writes only valid ids, once each', () => {
    expect(serializeSidebar({ collapsed: false, groups: ['data', 'Bad id', 'data', 'settings'] })).toBe('e:data.settings');
  });
});

describe('sidebarCookie', () => {
  it('keeps the choice for a year, for the whole site', () => {
    expect(sidebarCookie({ collapsed: true, groups: ['data'] }, { secure: true })).toBe(`${SIDEBAR_COOKIE}=c:data; Path=/; SameSite=Lax; Secure; Max-Age=31536000`);
    expect(sidebarCookie(DEFAULT_SIDEBAR, { secure: false })).toBe(`${SIDEBAR_COOKIE}=e; Path=/; SameSite=Lax; Max-Age=31536000`);
  });
});
