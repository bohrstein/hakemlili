import { describe, expect, it } from 'vitest';
import type { ReportRecord, ShareLinkRecord } from '@hakemli/db';
import { DEFAULTS, applyFilters, readFilters, reportLinks, reportStudies, writeFilters } from '../reportFilters';

const NOW = Date.parse('2026-11-22T12:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const ahead = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();

function link(overrides: Partial<ShareLinkRecord> = {}): ShareLinkRecord {
  return {
    id: 'l-1',
    recipient: 'Ayşe',
    createdAt: ago(48),
    createdBy: 'editor@acme.test',
    expiresAt: ahead(24),
    revokedAt: null,
    opens: 0,
    firstOpenedAt: null,
    lastOpenedAt: null,
    token: null,
    ...overrides,
  };
}

function report(overrides: Partial<ReportRecord> = {}): ReportRecord {
  return {
    id: 'r-1',
    slug: 'rapor-1',
    title: 'Birinci',
    kind: 'html',
    studyId: 's-1',
    studyName: 'Çalışma A',
    sizeBytes: 1000,
    scripts: 0,
    media: 0,
    connection: null,
    publishedAt: ago(24),
    publishedBy: 'editor@acme.test',
    links: [],
    ...overrides,
  };
}

describe('readFilters', () => {
  it('reads every field and falls back to defaults for unknown values', () => {
    expect(readFilters(new URLSearchParams(''))).toEqual(DEFAULTS);
    expect(readFilters(new URLSearchParams('sort=oldest&kind=snapshot&study=abc&links=withLive&q=destek'))).toEqual({
      sort: 'oldest',
      kind: 'snapshot',
      study: 'abc',
      links: 'withLive',
      query: 'destek',
    });
    expect(readFilters(new URLSearchParams('sort=bogus&kind=none&links=sideways'))).toEqual(DEFAULTS);
  });
});

describe('writeFilters', () => {
  it('leaves defaults out of the address and keeps other params alone', () => {
    const base = new URLSearchParams('page=2');
    expect(writeFilters(base, { kind: 'html' }).toString()).toBe('page=2&kind=html');
    expect(writeFilters(new URLSearchParams('kind=html'), { kind: 'all' }).toString()).toBe('');
    expect(writeFilters(new URLSearchParams(''), { study: null }).toString()).toBe('');
    expect(writeFilters(new URLSearchParams(''), { query: 'kasım' }).toString()).toBe('q=kas%C4%B1m');
    expect(writeFilters(new URLSearchParams('q=old'), { query: '' }).toString()).toBe('');
  });
});

describe('applyFilters', () => {
  const reports: ReportRecord[] = [
    report({ id: 'a', title: 'C', publishedAt: ago(10), kind: 'html', studyId: 's-1', studyName: 'A' }),
    report({ id: 'b', title: 'A', publishedAt: ago(48), kind: 'snapshot', studyId: 's-2', studyName: 'B', links: [link({ expiresAt: ahead(1), lastOpenedAt: ago(1) })] }),
    report({ id: 'c', title: 'B', publishedAt: ago(100), kind: 'snapshot', studyId: 's-1', studyName: 'A', links: [link({ id: 'l-2', expiresAt: ago(1), lastOpenedAt: ago(200) })] }),
    report({ id: 'd', title: 'D', publishedAt: ago(5), kind: 'html', studyId: null, studyName: null, links: [link({ id: 'l-3', revokedAt: ago(10) })] }),
  ];

  it('sorts newest first by default', () => {
    expect(applyFilters(reports, DEFAULTS, NOW).map((r) => r.id)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('sorts oldest first', () => {
    expect(applyFilters(reports, { ...DEFAULTS, sort: 'oldest' }, NOW).map((r) => r.id)).toEqual(['c', 'b', 'a', 'd']);
  });
  it('sorts by title', () => {
    expect(applyFilters(reports, { ...DEFAULTS, sort: 'title' }, NOW).map((r) => r.id)).toEqual(['b', 'c', 'a', 'd']);
  });
  it('sorts by link count, stable on ties', () => {
    expect(applyFilters(reports, { ...DEFAULTS, sort: 'links' }, NOW).map((r) => r.id)).toEqual(['b', 'c', 'd', 'a']);
  });
  it('sorts by last opened; reports with no opens go last', () => {
    expect(applyFilters(reports, { ...DEFAULTS, sort: 'lastOpened' }, NOW).map((r) => r.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('filters by kind', () => {
    expect(applyFilters(reports, { ...DEFAULTS, kind: 'html' }, NOW).map((r) => r.id)).toEqual(['d', 'a']);
    expect(applyFilters(reports, { ...DEFAULTS, kind: 'snapshot' }, NOW).map((r) => r.id)).toEqual(['b', 'c']);
  });
  it('filters by study id', () => {
    expect(applyFilters(reports, { ...DEFAULTS, study: 's-1' }, NOW).map((r) => r.id)).toEqual(['a', 'c']);
    expect(applyFilters(reports, { ...DEFAULTS, study: 's-2' }, NOW).map((r) => r.id)).toEqual(['b']);
  });
  it('filters by link state', () => {
    expect(applyFilters(reports, { ...DEFAULTS, links: 'none' }, NOW).map((r) => r.id)).toEqual(['a']);
    expect(applyFilters(reports, { ...DEFAULTS, links: 'withLive' }, NOW).map((r) => r.id)).toEqual(['b']);
    expect(applyFilters(reports, { ...DEFAULTS, links: 'expiredOnly' }, NOW).map((r) => r.id)).toEqual(['d', 'c']);
  });

  it('combines filters and sorting', () => {
    expect(applyFilters(reports, { sort: 'title', kind: 'snapshot', study: 's-1', links: 'all', query: '' }, NOW).map((r) => r.id)).toEqual(['c']);
  });

  it('searches the title, slug, study name and link recipient, case-insensitively', () => {
    const r: ReportRecord[] = [
      report({ id: 'a', title: 'Kasım değerlendirmesi', slug: 'kasim', studyName: 'Destek', links: [link({ recipient: 'Ayşe, Pazarlama' })] }),
      report({ id: 'b', title: 'Aralık', slug: 'aralik', studyName: 'Ürün', links: [link({ id: 'l-2', recipient: 'Mehmet' })] }),
      report({ id: 'c', title: 'Yıl sonu', slug: 'yil', studyName: 'İade', links: [] }),
    ];
    expect(applyFilters(r, { ...DEFAULTS, query: 'kasim' }, NOW).map((x) => x.id)).toEqual(['a']);
    expect(applyFilters(r, { ...DEFAULTS, query: 'ayşe' }, NOW).map((x) => x.id)).toEqual(['a']);
    expect(applyFilters(r, { ...DEFAULTS, query: 'destek' }, NOW).map((x) => x.id)).toEqual(['a']);
    expect(applyFilters(r, { ...DEFAULTS, query: 'İADE' }, NOW).map((x) => x.id)).toEqual(['c']);
    expect(applyFilters(r, { ...DEFAULTS, query: 'yok' }, NOW)).toEqual([]);
    // Empty query behaves like no filter.
    expect(applyFilters(r, { ...DEFAULTS, query: '   ' }, NOW).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('reportStudies', () => {
  it('returns distinct studies alphabetical, ignoring reports with no study', () => {
    const r: ReportRecord[] = [
      report({ id: '1', studyId: 's-2', studyName: 'Çizgi' }),
      report({ id: '2', studyId: 's-1', studyName: 'Alfa' }),
      report({ id: '3', studyId: 's-2', studyName: 'Çizgi' }),
      report({ id: '4', studyId: null, studyName: null }),
    ];
    expect(reportStudies(r)).toEqual([
      { id: 's-1', name: 'Alfa' },
      { id: 's-2', name: 'Çizgi' },
    ]);
  });
});

describe('reportLinks', () => {
  it('labels each link with its current state', () => {
    const r = report({
      links: [
        link({ id: 'live' }),
        link({ id: 'expired', expiresAt: ago(1) }),
        link({ id: 'revoked', revokedAt: ago(5) }),
      ],
    });
    expect(reportLinks(r, NOW).map((entry) => `${entry.link.id}:${entry.state}`)).toEqual([
      'live:live',
      'expired:expired',
      'revoked:revoked',
    ]);
  });
});
