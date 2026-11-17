import { describe, expect, it } from 'vitest';
import { subjectOf } from '../jwt';

const token = (claims: unknown) => `e30.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.signature`;

describe('subjectOf', () => {
  it('reads the subject of a token', () => {
    expect(subjectOf(token({ sub: '22222222-2222-4222-8222-222222222222', role: 'authenticated' }))).toBe('22222222-2222-4222-8222-222222222222');
  });

  it('is null for no token, a broken one, or one without a usable subject', () => {
    for (const value of [null, undefined, '', 'one-part', 'a.!!!.c', token({ role: 'anon' }), token({ sub: 42 }), token({ sub: '' }), token({ sub: 'x'.repeat(129) })]) {
      expect(subjectOf(value)).toBeNull();
    }
  });
});
