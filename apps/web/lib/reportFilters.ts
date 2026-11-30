/**
 * The reports list (docs/product/surfaces.md, "Reports") sorts and filters client-side: the console already fetches
 * every report of the organization in one call, so a page's choice of sort or filter is a pure transformation of the
 * list. The console keeps the choice in the URL so a refresh or a bookmark keeps the view.
 */
import { linkState } from '@hakemli/core';
import type { ReportRecord, ShareLinkRecord } from '@hakemli/db';

export const SORTS = ['newest', 'oldest', 'title', 'links', 'lastOpened'] as const;
export type Sort = (typeof SORTS)[number];

export const KINDS = ['all', 'html', 'snapshot'] as const;
export type Kind = (typeof KINDS)[number];

export const LINK_STATES = ['all', 'withLive', 'expiredOnly', 'none'] as const;
export type LinkFilter = (typeof LINK_STATES)[number];

export type ReportFilters = { sort: Sort; kind: Kind; study: string | null; links: LinkFilter; query: string };

export const DEFAULTS: ReportFilters = { sort: 'newest', kind: 'all', study: null, links: 'all', query: '' };

/** The list a page reads from the address, with every missing piece taking its default. */
export function readFilters(params: URLSearchParams): ReportFilters {
  const sort = params.get('sort');
  const kind = params.get('kind');
  const study = params.get('study');
  const links = params.get('links');
  const query = params.get('q');
  return {
    sort: (SORTS as readonly string[]).includes(sort ?? '') ? (sort as Sort) : DEFAULTS.sort,
    kind: (KINDS as readonly string[]).includes(kind ?? '') ? (kind as Kind) : DEFAULTS.kind,
    study: study && study.trim() ? study : null,
    links: (LINK_STATES as readonly string[]).includes(links ?? '') ? (links as LinkFilter) : DEFAULTS.links,
    query: query ?? '',
  };
}

/** The address a choice writes, with every default left out so links stay short. */
export function writeFilters(params: URLSearchParams, change: Partial<ReportFilters>): URLSearchParams {
  const current = readFilters(params);
  const next = { ...current, ...change };
  const out = new URLSearchParams(params.toString());
  const set = (key: string, value: string | null, defaultValue: string | null) => {
    if (value === null || value === defaultValue) out.delete(key);
    else out.set(key, value);
  };
  set('sort', next.sort, DEFAULTS.sort);
  set('kind', next.kind, DEFAULTS.kind);
  set('study', next.study, DEFAULTS.study);
  set('links', next.links, DEFAULTS.links);
  set('q', next.query.trim() || null, '');
  return out;
}

const normalize = (text: string) => text.toLocaleLowerCase('tr');

const lastOpenedOf = (report: ReportRecord) =>
  report.links.reduce<number>((top, link) => (link.lastOpenedAt ? Math.max(top, Date.parse(link.lastOpenedAt)) : top), 0);

function matches(report: ReportRecord, filters: ReportFilters, now: number): boolean {
  if (filters.kind !== 'all' && report.kind !== filters.kind) return false;
  if (filters.study && report.studyId !== filters.study) return false;
  if (filters.links !== 'all') {
    const states = report.links.map((link) => linkState(link, now));
    if (filters.links === 'none' && states.length > 0) return false;
    if (filters.links === 'withLive' && !states.includes('live')) return false;
    if (filters.links === 'expiredOnly' && (states.length === 0 || states.some((state) => state === 'live'))) return false;
  }
  const q = normalize(filters.query.trim());
  if (q) {
    const haystack = [report.title, report.slug, report.studyName ?? '', ...report.links.map((link) => link.recipient)].map(normalize).join(' ');
    if (!haystack.includes(q)) return false;
  }
  return true;
}

function compare(a: ReportRecord, b: ReportRecord, sort: Sort): number {
  switch (sort) {
    case 'newest':
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    case 'oldest':
      return Date.parse(a.publishedAt) - Date.parse(b.publishedAt);
    case 'title':
      return a.title.localeCompare(b.title, 'tr', { sensitivity: 'base' });
    case 'links':
      return b.links.length - a.links.length;
    case 'lastOpened':
      return lastOpenedOf(b) - lastOpenedOf(a);
  }
}

/** Applies a page's sort and filters to the full list; stable where the chosen sort ties, by id. */
export function applyFilters(reports: readonly ReportRecord[], filters: ReportFilters, now: number): ReportRecord[] {
  const shown = reports.filter((report) => matches(report, filters, now));
  // A map of each report's first position preserves input order when the sort comparator ties.
  const positions = new Map(reports.map((report, index) => [report.id, index]));
  return shown.slice().sort((a, b) => {
    const diff = compare(a, b, filters.sort);
    if (diff !== 0) return diff;
    return (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0);
  });
}

/** The distinct studies a list's reports name, for a dropdown filter. Alphabetical by name. */
export function reportStudies(reports: readonly ReportRecord[]): readonly { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const report of reports) {
    if (report.studyId && report.studyName) seen.set(report.studyId, report.studyName);
  }
  return [...seen.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' }));
}

/** Every link of a report and its current state, kept in link order. */
export function reportLinks(report: ReportRecord, now: number): readonly { link: ShareLinkRecord; state: 'live' | 'expired' | 'revoked' }[] {
  return report.links.map((link) => ({ link, state: linkState(link, now) }));
}
