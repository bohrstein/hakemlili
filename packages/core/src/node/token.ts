import { createHash, randomBytes } from 'node:crypto';

/** A link's secret: 32 random bytes, base64url, so 43 characters. Only its hash is stored. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function isTokenShape(token: string | null | undefined): token is string {
  return !!token && TOKEN_SHAPE.test(token);
}

/** The same hash the database computes: encode(sha256(convert_to(token, 'UTF8')), 'hex'). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
