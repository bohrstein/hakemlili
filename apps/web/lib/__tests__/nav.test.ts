import { describe, expect, it } from 'vitest';
import { consoleNav, currentLeaf, groupOf, initialOpenGroups, opsNav, trail } from '../nav';

const ids = (nav: ReturnType<typeof consoleNav>) => ({ main: nav.main.map((entry) => entry.id), groups: nav.groups.map((group) => [group.id, group.children.map((child) => child.id)]) });

describe('consoleNav', () => {
  it('has studies, reports and panel, and two groups: data and settings', () => {
    expect(ids(consoleNav('acme', { managesKeys: true }))).toEqual({
      main: ['studies', 'reports', 'panel'],
      groups: [
        ['data', ['datasets', 'connections']],
        ['settings', ['members', 'keys']],
      ],
    });
  });

  it('keeps the keys page for the people who manage keys; Settings stays a group for the others', () => {
    const nav = consoleNav('acme', { managesKeys: false });
    expect(ids(nav).groups[1]).toEqual(['settings', ['members']]);
    expect(nav.groups[1]?.kind).toBe('group');
  });

  it('points at the real routes', () => {
    const nav = consoleNav('a b', { managesKeys: true });
    expect(nav.main.map((entry) => entry.kind === 'link' && entry.href)).toEqual(['/c/a%20b/studies', '/c/a%20b/reports', '/c/a%20b/panel']);
    expect(nav.groups.flatMap((group) => group.children.map((child) => child.href))).toEqual(['/c/a%20b/data/datasets', '/c/a%20b/data/connections', '/c/a%20b/settings/members', '/c/a%20b/settings/keys']);
  });
});

describe('opsNav', () => {
  it('has the quality queue and the panel requests, no groups', () => {
    expect(opsNav().main.map((entry) => entry.id)).toEqual(['quality', 'panels']);
    expect(opsNav().groups).toEqual([]);
  });
});

describe('which row and group a page belongs to', () => {
  const nav = consoleNav('acme', { managesKeys: false });

  it('finds a section by its address and below it', () => {
    expect(currentLeaf(nav, '/c/acme/studies')).toEqual({ id: 'studies', group: null });
    expect(currentLeaf(nav, '/c/acme/studies/abc/details')).toEqual({ id: 'studies', group: null });
    expect(currentLeaf(nav, '/c/acme/data/datasets/42')).toEqual({ id: 'datasets', group: 'data' });
  });

  it('does not take a longer word for the same section', () => {
    expect(currentLeaf(nav, '/c/acme/studiesx')).toBeNull();
    expect(currentLeaf(nav, '/c/acme')).toBeNull();
  });

  it('knows the group of a page, even one whose row this person does not have', () => {
    expect(groupOf(nav, '/c/acme/settings/members')).toBe('settings');
    expect(groupOf(nav, '/c/acme/settings/keys')).toBe('settings');
    expect(groupOf(nav, '/c/acme/panel')).toBeNull();
  });

  it('opens the page\'s group and what the person left open, and ignores groups that do not exist', () => {
    expect(initialOpenGroups(nav, '/c/acme/data/connections', [])).toEqual(['data']);
    expect(initialOpenGroups(nav, '/c/acme/panel', ['settings', 'nope'])).toEqual(['settings']);
    expect(initialOpenGroups(nav, '/c/acme/settings/members', ['data'])).toEqual(['data', 'settings']);
  });
});

describe('trail', () => {
  const nav = consoleNav('acme', { managesKeys: true });
  it('is the section, or the group and then the page', () => {
    expect(trail(nav, '/c/acme/reports/1')).toEqual(['reports']);
    expect(trail(nav, '/c/acme/data/connections')).toEqual(['data', 'connections']);
    expect(trail(nav, '/c/acme/settings/keys')).toEqual(['settings', 'keys']);
  });
  it('is empty on the organization\'s front page', () => {
    expect(trail(nav, '/c/acme')).toEqual([]);
  });
});
