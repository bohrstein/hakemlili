import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

/**
 * A report is stored sealed: gzip, then AES-256-GCM, so whoever can read the database tables cannot read the report; the
 * key lives only in the host's environment and in the operator's terminal. The slug is bound in as associated data, so a
 * sealed report cannot be passed off as another one. The associated-data prefix is kept as in the first system so reports
 * sealed there still open.
 *
 * Format: `v1.<iv>.<tag>.<data>`, each part base64url.
 */
const VERSION = 'v1';

function keyBytes(keyB64: string): Buffer {
  const key = Buffer.from(keyB64.trim(), 'base64');
  if (key.length !== 32) throw new Error('the vault key must be 32 bytes, base64 (openssl rand -base64 32)');
  return key;
}

const aad = (slug: string) => Buffer.from(`eval-share:${slug}`, 'utf8');

export function seal(html: string, slug: string, keyB64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBytes(keyB64), iv);
  cipher.setAAD(aad(slug));
  const data = Buffer.concat([cipher.update(gzipSync(Buffer.from(html, 'utf8'), { level: 9 })), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.');
}

export function open(sealed: string, slug: string, keyB64: string): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== VERSION || !iv || !tag || !data) throw new Error('not a sealed report');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(keyB64), Buffer.from(iv, 'base64url'));
  decipher.setAAD(aad(slug));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const zipped = Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]);
  return gunzipSync(zipped).toString('utf8');
}
