import { createRateLimiter } from '@hakemli/core';
import { describe, expect, it, vi } from 'vitest';
import { serveSkill, type SkillDeps } from '../skillRoute';

const CONTENT = '# Hakemli from an agent\n\nSample skill content.\n';

function deps(read: SkillDeps['read'] = async () => CONTENT, overrides: Partial<SkillDeps> = {}): SkillDeps {
  return {
    read,
    limiter: createRateLimiter({ limit: 60, windowMs: 60_000 }),
    now: () => 0,
    ...overrides,
  };
}

describe('serveSkill', () => {
  it('answers with the file as a markdown download', async () => {
    const response = await serveSkill({ caller: '203.0.113.7' }, deps());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="hakemli-skill.md"');
    expect(response.headers.get('cache-control')).toBe('public, max-age=300');
    expect(await response.text()).toBe(CONTENT);
  });

  it('answers 503 when the file cannot be read', async () => {
    const read = vi.fn(async () => {
      throw new Error('ENOENT');
    });
    const response = await serveSkill({ caller: '203.0.113.7' }, deps(read));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'unavailable' });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('answers 429 when the caller is over the budget', async () => {
    const d = deps(undefined, { limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    const first = await serveSkill({ caller: '203.0.113.7' }, d);
    expect(first.status).toBe(200);
    const second = await serveSkill({ caller: '203.0.113.7' }, d);
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ error: 'too_often' });
  });

  it('shares one budget between callers with no address', async () => {
    const d = deps(undefined, { limiter: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
    expect((await serveSkill({ caller: null }, d)).status).toBe(200);
    expect((await serveSkill({ caller: null }, d)).status).toBe(429);
  });
});
