import { opsPath, orgPath } from './paths';

/**
 * The shape of the sidebar (D-051), as data: which rows exist for whom, which group a page lives in, and the trail
 * the top bar shows. Pure, so it is tested; the shell draws it and the frames give it words. An `id` is also the
 * catalog key (`console.nav.<id>`) and, for a group, the id kept in the `hk_sidebar` cookie.
 */
export type IconName = 'studies' | 'reports' | 'panel' | 'data' | 'settings' | 'quality' | 'switch';

export type NavLeaf<Id extends string = string> = { id: Id; href: string };
export type NavLink<Id extends string = string> = NavLeaf<Id> & { kind: 'link'; icon: IconName };
export type NavGroup<Id extends string = string> = { kind: 'group'; id: Id; icon: IconName; base: string; children: readonly NavLeaf<Id>[] };
export type NavEntry<Id extends string = string> = NavLink<Id> | NavGroup<Id>;
export type NavModel<Id extends string = string> = { main: readonly NavEntry<Id>[]; groups: readonly NavGroup<Id>[] };

export type ConsoleNavId = 'studies' | 'reports' | 'panel' | 'data' | 'datasets' | 'connections' | 'settings' | 'members' | 'keys';
export type OpsNavId = 'quality' | 'panels';

/** The console's rows. Keys are an owner's and an admin's to manage (D-044), so only they get that page. */
export function consoleNav(slug: string, { managesKeys }: { managesKeys: boolean }): { main: readonly NavEntry<ConsoleNavId>[]; groups: readonly NavGroup<ConsoleNavId>[] } {
  const link = (id: ConsoleNavId, icon: IconName): NavLink<ConsoleNavId> => ({ kind: 'link', id, icon, href: orgPath(slug, id) });
  const data: NavGroup<ConsoleNavId> = {
    kind: 'group',
    id: 'data',
    icon: 'data',
    base: orgPath(slug, 'data'),
    children: [
      { id: 'datasets', href: orgPath(slug, 'data', 'datasets') },
      { id: 'connections', href: orgPath(slug, 'data', 'connections') },
    ],
  };
  const settings: NavGroup<ConsoleNavId> = {
    kind: 'group',
    id: 'settings',
    icon: 'settings',
    base: orgPath(slug, 'settings'),
    children: [{ id: 'members', href: orgPath(slug, 'settings', 'members') }, ...(managesKeys ? [{ id: 'keys' as const, href: orgPath(slug, 'settings', 'keys') }] : [])],
  };
  return { main: [link('studies', 'studies'), link('reports', 'reports'), link('panel', 'panel')], groups: [data, settings] };
}

/** Our own staff's rows: the quality queue and the panel requests. */
export function opsNav(): { main: readonly NavEntry<OpsNavId>[]; groups: readonly NavGroup<OpsNavId>[] } {
  return {
    main: [
      { kind: 'link', id: 'quality', icon: 'quality', href: opsPath('kalite') },
      { kind: 'link', id: 'panels', icon: 'panel', href: opsPath('paneller') },
    ],
    groups: [],
  };
}

/** Is `pathname` this address or below it? */
export const isUnder = (pathname: string, href: string): boolean => pathname === href || pathname.startsWith(`${href}/`);

/** The row of a page: the deepest one whose address holds the path. A group's own row counts only for its pages. */
export function currentLeaf<Id extends string>(nav: NavModel<Id>, pathname: string): { id: Id; group: Id | null } | null {
  for (const entry of nav.main) if (entry.kind === 'link' && isUnder(pathname, entry.href)) return { id: entry.id, group: null };
  for (const group of nav.groups) {
    const child = group.children.find((leaf) => isUnder(pathname, leaf.href));
    if (child) return { id: child.id, group: group.id };
  }
  return null;
}

/** The group a page lives in, if any. A path under a group's base that has no row of its own (a page for a role without it) still counts. */
export function groupOf<Id extends string>(nav: NavModel<Id>, pathname: string): Id | null {
  const leaf = currentLeaf(nav, pathname);
  if (leaf?.group) return leaf.group;
  return nav.groups.find((group) => isUnder(pathname, group.base))?.id ?? null;
}

/** The open groups on arrival: the ones the person left open, and the one the page is in. Only groups that exist count. */
export function initialOpenGroups<Id extends string>(nav: NavModel<Id>, pathname: string, remembered: readonly string[]): Id[] {
  const here = groupOf(nav, pathname);
  return nav.groups.filter((group) => group.id === here || remembered.includes(group.id)).map((group) => group.id);
}

/** The top bar's trail after the organization: the group, then the page. Empty on the front page of the organization. */
export function trail<Id extends string>(nav: NavModel<Id>, pathname: string): Id[] {
  const leaf = currentLeaf(nav, pathname);
  if (!leaf) return [];
  return leaf.group ? [leaf.group, leaf.id] : [leaf.id];
}

