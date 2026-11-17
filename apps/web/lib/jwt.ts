/**
 * The subject of an access token, read without checking the signature. For keying a rate limit and for an early 401
 * only: every decision about data is made by the database, which checks the token itself.
 */
export function subjectOf(token: string | null | undefined): string | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    const sub = (claims as { sub?: unknown }).sub;
    return typeof sub === 'string' && sub.length > 0 && sub.length <= 128 ? sub : null;
  } catch {
    return null;
  }
}
