import { createHash } from 'node:crypto';

/**
 * The base64 sha256 of every inline script of a document, as content security policy sources (`sha256-...`): the share
 * page runs these and no other script. A script with a `src` is skipped: the policy never lets one load.
 */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const [, attrs = '', body = ''] of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(attrs)) continue;
    hashes.push(`sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}`);
  }
  return hashes;
}
