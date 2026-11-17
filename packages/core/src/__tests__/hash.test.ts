import { describe, expect, it } from 'vitest';
import { fnv1a } from '../hash';

describe('fnv1a', () => {
  it('matches the published 32-bit FNV-1a test vectors', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
    expect(fnv1a('foobar')).toBe(0xbf9cf968);
  });

  it('always returns an unsigned 32-bit integer', () => {
    for (const s of ['x', 'seed-1:card-7', 'ünïcödé', 'a'.repeat(500)]) {
      const h = fnv1a(s);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(0xffffffff);
    }
  });

  it('gives the same value every time and different values for different text', () => {
    expect(fnv1a('seed-1:card-1')).toBe(fnv1a('seed-1:card-1'));
    expect(fnv1a('seed-1:card-1')).not.toBe(fnv1a('seed-1:card-2'));
  });
});
