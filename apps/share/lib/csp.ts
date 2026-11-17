/**
 * The content security policies of the share origin's own answers (docs/architecture/security.md, "Origins, headers,
 * uploaded HTML"). Ported from eval-share's `lib/csp.ts`, with the `sandbox` directive added (D-008).
 */

import { GCS_HOST, type StorageProvider } from '@hakemli/core';

const HASH = /^sha256-[A-Za-z0-9+/]{43}=$/;
// S3 naming rules (packages/connectors/src/connection.ts) and a region's shape: nothing here can add a directive.
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/;

/** A bucket a report shows files of; without `provider` it is S3's. */
export type MediaBucket = { provider?: StorageProvider; bucket: string; region: string | null };

/**
 * Where a signed link to these buckets lands: for S3, the bucket's own host and the regional host of a path-style link;
 * for Google Cloud Storage, its one host (links there are path-style).
 */
export function bucketOrigins(buckets: readonly MediaBucket[]): string[] {
  const origins = new Set<string>();
  for (const { provider, bucket, region } of buckets) {
    if (provider === 'gcs') {
      origins.add(`https://${GCS_HOST}`);
      continue;
    }
    if (!BUCKET.test(bucket) || !region || !REGION.test(region)) continue;
    origins.add(`https://${bucket}.s3.${region}.amazonaws.com`);
    origins.add(`https://s3.${region}.amazonaws.com`);
  }
  return [...origins].sort();
}

/**
 * An uploaded report's policy. Only its own inline scripts run (by hash); pictures and media come from this origin,
 * which redirects to the bucket, and from the bucket; it may open no connection, submit no form, be framed by nothing.
 * `sandbox allow-scripts` without `allow-same-origin` runs it in an opaque origin: its scripts can read no cookie and no
 * storage of this origin, and the requests it makes carry no cookie of it.
 */
export function reportCsp({ scriptHashes, self, buckets }: { scriptHashes: readonly string[]; self: string; buckets: readonly MediaBucket[] }): string {
  const hashes = scriptHashes.filter((hash) => HASH.test(hash)).map((hash) => `'${hash}'`);
  // Under `sandbox`, 'self' may not match this origin in every browser, so it is also named.
  const here = ["'self'", ...(ORIGIN.test(self) ? [self] : [])];
  const media = bucketOrigins(buckets);
  return [
    "default-src 'none'",
    `script-src ${hashes.join(' ') || "'none'"}`,
    // The report styles elements inline and may load its typeface from Google Fonts.
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    `img-src ${[...here, 'data:', 'blob:', ...media].join(' ')}`,
    `media-src ${[...here, 'blob:', ...media].join(' ')}`,
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    'sandbox allow-scripts',
  ].join('; ');
}

/** The neutral pages and a frozen snapshot: no script at all, nothing to load, nothing to frame them. */
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";
