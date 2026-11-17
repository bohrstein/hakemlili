/**
 * A per-key request budget in a fixed window, with time passed in. It lives in one server instance's memory: it stops
 * one person hammering one instance, not a crowd across many (docs/architecture/bucket-access.md, "Media route").
 */
export type RateLimiter = {
  /** Spends one request of `key`'s budget at `now` (milliseconds). False when the budget is spent. */
  take(key: string, now: number): boolean;
};

export function createRateLimiter({ limit, windowMs, maxKeys = 10_000 }: { limit: number; windowMs: number; maxKeys?: number }): RateLimiter {
  if (!Number.isInteger(limit) || limit < 1 || !(windowMs > 0)) throw new RangeError('A rate limit needs a positive limit and window.');
  const windows = new Map<string, { start: number; count: number }>();

  return {
    take(key, now) {
      const current = windows.get(key);
      if (!current || now - current.start >= windowMs) {
        // Old windows are forgotten when the map grows, so a stream of new keys cannot grow it without bound.
        if (!current && windows.size >= maxKeys) {
          for (const [other, window] of windows) if (now - window.start >= windowMs) windows.delete(other);
          if (windows.size >= maxKeys) windows.delete(windows.keys().next().value as string);
        }
        windows.set(key, { start: now, count: 1 });
        return true;
      }
      if (current.count >= limit) return false;
      current.count += 1;
      return true;
    },
  };
}
