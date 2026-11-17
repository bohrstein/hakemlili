import { describe, expect, it, vi } from 'vitest';
import { createCredentialCache } from '../credentialCache';
import type { Credentials } from '../credentials';
import { fixedNow, temporaryCredentials } from './fixtures';

const setup = () => {
  const clock = fixedNow();
  const cache = createCredentialCache({ now: clock.now });
  let issued = 0;
  const fetcher = vi.fn(async (): Promise<Credentials> => {
    issued += 1;
    return { ...temporaryCredentials(clock.at(3600)), sessionToken: `token-${issued}` };
  });
  return { clock, cache, fetcher };
};

describe('credential cache', () => {
  it('reuses credentials that are far from expiry', async () => {
    const { cache, fetcher } = setup();
    await cache.get('k', fetcher);
    await cache.get('k', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('refreshes once remaining time is at or below 300 s plus a 60 s margin', async () => {
    const { clock, cache, fetcher } = setup();
    await cache.get('k', fetcher);
    clock.advance(3600 - 361);
    await cache.get('k', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1); // 361 s left: still reusable
    clock.advance(1);
    await cache.get('k', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2); // 360 s left: refreshed
  });

  it('keeps credentials longer than a short link needs, and refreshes earlier for a long link', async () => {
    const { clock, cache, fetcher } = setup();
    await cache.get('k', fetcher, 900);
    clock.advance(3600 - 961);
    await cache.get('k', fetcher, 900);
    expect(fetcher).toHaveBeenCalledTimes(1); // 961 s left > 900 + 60
    clock.advance(1);
    await cache.get('k', fetcher, 900);
    expect(fetcher).toHaveBeenCalledTimes(2); // 960 s left
  });

  it('refuses to reuse credentials that would expire before a 2700 s link does', async () => {
    const { clock, cache, fetcher } = setup();
    await cache.get('k', fetcher, 2700);
    clock.advance(800); // 2800 s left: reusable for 2700 + 60
    await cache.get('k', fetcher, 2700);
    expect(fetcher).toHaveBeenCalledTimes(1);
    clock.advance(100); // 2700 s left: not enough for a 2700 s link
    await cache.get('k', fetcher, 2700);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    const { cache, fetcher } = setup();
    const [a, b, c] = await Promise.all([cache.get('k', fetcher), cache.get('k', fetcher), cache.get('k', fetcher)]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('does not cache a failed fetch', async () => {
    const { cache } = setup();
    const failing = vi.fn(async (): Promise<Credentials> => {
      throw new Error('upstream');
    });
    await expect(cache.get('k', failing)).rejects.toThrow('upstream');
    await expect(cache.get('k', failing)).rejects.toThrow('upstream');
    expect(failing).toHaveBeenCalledTimes(2);
    const ok = vi.fn(async () => temporaryCredentials(new Date('2030-01-01')));
    await expect(cache.get('k', ok)).resolves.toBeDefined();
  });

  it('keeps a separate entry per key', async () => {
    const { cache, fetcher } = setup();
    const a = await cache.get('a', fetcher);
    const b = await cache.get('b', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(a.sessionToken).not.toBe(b.sessionToken);
  });

  it('reuses credentials without an expiry indefinitely', async () => {
    const { clock, cache } = setup();
    const fetcher = vi.fn(async () => ({ accessKeyId: 'a', secretAccessKey: 's' }));
    await cache.get('k', fetcher);
    clock.advance(10 * 365 * 24 * 3600);
    await cache.get('k', fetcher, 3600);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
