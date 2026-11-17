import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '../rateLimit';

describe('createRateLimiter', () => {
  it('lets the budget through and refuses the next request in the same window', () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 1000 });
    expect([0, 10, 20, 30].map((t) => limiter.take('me', t))).toEqual([true, true, true, false]);
  });

  it('starts a new budget when the window has passed', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.take('me', 0)).toBe(true);
    expect(limiter.take('me', 999)).toBe(false);
    expect(limiter.take('me', 1000)).toBe(true);
  });

  it('keeps one budget per key', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.take('me', 0)).toBe(true);
    expect(limiter.take('you', 0)).toBe(true);
    expect(limiter.take('me', 1)).toBe(false);
  });

  it('forgets old keys instead of growing without bound', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 2 });
    limiter.take('a', 0);
    limiter.take('b', 0);
    // A third key evicts the oldest; the limiter keeps working.
    expect(limiter.take('c', 1)).toBe(true);
    expect(limiter.take('c', 2)).toBe(false);
  });

  it('refuses a limit that makes no sense', () => {
    expect(() => createRateLimiter({ limit: 0, windowMs: 1000 })).toThrow(RangeError);
    expect(() => createRateLimiter({ limit: 1.5, windowMs: 1000 })).toThrow(RangeError);
    expect(() => createRateLimiter({ limit: 1, windowMs: 0 })).toThrow(RangeError);
  });
});
