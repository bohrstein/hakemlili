/**
 * In-memory cache of temporary credentials (docs/architecture/bucket-access.md, Credential cache).
 *
 * A presigned URL dies when the credentials that signed it expire, so a cached set is reused only while
 * `remaining > max(300 s, linkLifetime) + 60 s`. Concurrent callers for one key share one request; a failed request is
 * not cached; credentials without `expiresAt` (static keys) are reused for ever.
 */
import type { Credentials } from './credentials';

export const MIN_REMAINING_SECONDS = 300;
export const SAFETY_MARGIN_SECONDS = 60;

export type CredentialCache = {
  get(key: string, fetcher: () => Promise<Credentials>, validForSeconds?: number): Promise<Credentials>;
  clear(): void;
};

export function createCredentialCache({ now }: { now: () => Date }): CredentialCache {
  const entries = new Map<string, Credentials>();
  const inflight = new Map<string, Promise<Credentials>>();

  const reusable = (credentials: Credentials, validForSeconds: number): boolean => {
    if (!credentials.expiresAt) return true;
    const remainingMs = credentials.expiresAt.getTime() - now().getTime();
    return remainingMs > (Math.max(MIN_REMAINING_SECONDS, validForSeconds) + SAFETY_MARGIN_SECONDS) * 1000;
  };

  return {
    async get(key, fetcher, validForSeconds = 0) {
      const cached = entries.get(key);
      if (cached && reusable(cached, validForSeconds)) return cached;
      const pending = inflight.get(key);
      if (pending) return pending;
      const request = (async () => {
        try {
          const fresh = await fetcher();
          entries.set(key, fresh);
          return fresh;
        } finally {
          inflight.delete(key);
        }
      })();
      inflight.set(key, request);
      return request;
    },
    clear() {
      entries.clear();
      inflight.clear();
    },
  };
}
