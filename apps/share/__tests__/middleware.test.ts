import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { middleware } from '../middleware';

const at = (path: string) => middleware(new NextRequest(`https://share.example${path}`));

describe('the share middleware', () => {
  it('leaves a link\'s policy to its route, and sets every other header there too', () => {
    for (const path of ['/r/abc', '/r/abc/m/exports/a.mp4']) {
      const res = at(path);
      expect(res.headers.get('content-security-policy')).toBeNull();
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-robots-tag')).toBe('noindex');
    }
  });

  it('keeps the floor policy on every other page', () => {
    for (const path of ['/', '/r/', '/r/abc/other', '/r/abc/m/']) {
      expect(at(path).headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    }
  });
});
