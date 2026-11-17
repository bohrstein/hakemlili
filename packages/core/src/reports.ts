/**
 * Uploaded reports and their share links as plain rules (docs/architecture/security.md, "Origins, headers, uploaded
 * HTML" and "Share links"). The web server uses them to publish, the share server to open, the console to show; the
 * database checks the same limits again (0009_reports.sql).
 */
import { isAllowedStorageKey } from './storageKey';

export const REPORT_LIMITS = {
  /** The document before sealing. */
  bytes: 25_000_000,
  /** What a browser may send to publish one: the document gzipped (a serverless function takes about 4.5 MB). */
  uploadBytes: 4_000_000,
  keys: 20_000,
  scripts: 500,
  titleLength: 120,
  recipientLength: 120,
  minDays: 1,
  maxDays: 90,
  defaultDays: 30,
} as const;

/** Stored in plain text and bound into the seal, so it stays neutral: 3 to 40 lowercase letters, digits and dashes. */
export const REPORT_SLUG = /^[a-z0-9][a-z0-9-]{2,39}$/;

/** A slug from a title, the way the database makes a study's: Turkish letters as their Latin ones, the rest as dashes. */
export function reportSlug(title: string): string {
  const latin = title
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/[çğıöşüâîû]/g, (letter) => 'cgiosuaiu'['çğıöşüâîû'.indexOf(letter)] ?? '');
  const slug = latin.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return slug.length >= 3 ? slug : `rapor-${slug || 'yeni'}`.slice(0, 40);
}

/** What a sealed report is bound to: its organization and slug, so a row moved to another cannot be opened as it. */
export const sealBinding = (orgId: string, slug: string) => `${orgId}/${slug}`;

/** Files a report may play or show from a bucket, by extension. */
export const REPORT_MEDIA_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg', 'mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac'] as const;

const CANDIDATE = new RegExp(`[A-Za-z0-9._/-]+\\.(?:${REPORT_MEDIA_EXTENSIONS.join('|')})(?![A-Za-z0-9])`, 'gi');

/**
 * The bucket objects a report names: every run of key characters ending in a media extension, taken whole or from any
 * `/` on (a URL's host is not part of a key), that is a plain key under the connection's prefix. A link signs these and
 * nothing else. The report's own format does not matter: a key it builds from pieces at run time is not found, and its
 * media does not play.
 */
export function reportMediaKeys(html: string, prefix: string): string[] {
  const keys = new Set<string>();
  for (const [match] of html.matchAll(CANDIDATE)) {
    let start = 0;
    for (;;) {
      const key = match.slice(start);
      if (isAllowedStorageKey(key, [prefix])) {
        keys.add(key);
        break;
      }
      const slash = match.indexOf('/', start);
      if (slash === -1) break;
      start = slash + 1;
    }
  }
  return [...keys].sort();
}

export type LinkState = 'live' | 'expired' | 'revoked';

/** Where a link stands at `now` (milliseconds): revoked wins over expired. */
export function linkState(link: { expiresAt: string; revokedAt: string | null }, now: number): LinkState {
  if (link.revokedAt) return 'revoked';
  return Date.parse(link.expiresAt) <= now ? 'expired' : 'live';
}
