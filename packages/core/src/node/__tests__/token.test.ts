import { describe, expect, it } from 'vitest';
import { hashToken, isTokenShape, newToken } from '../token';

describe('parity: eval-share', () => {
  it('is 43 url-safe characters, and never the same twice', () => {
    const a = newToken();
    expect(isTokenShape(a)).toBe(true);
    expect(a).toHaveLength(43);
    expect(newToken()).not.toBe(a);
  });

  it('rejects anything else before the database is asked', () => {
    expect(isTokenShape('local')).toBe(false);
    expect(isTokenShape(`${newToken()}x`)).toBe(false);
    expect(isTokenShape('a'.repeat(42) + '/')).toBe(false);
    expect(isTokenShape(null)).toBe(false);
  });

  it('hashes like the database: encode(sha256(convert_to(t, UTF8)), hex)', () => {
    // select encode(sha256(convert_to('abc', 'UTF8')), 'hex')
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('token in general', () => {
  it('hashes to 64 lower-case hex characters, the same way every time', () => {
    const t = newToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
  });

  it('hashes text as UTF-8', () => {
    // select encode(sha256(convert_to('', 'UTF8')), 'hex')
    expect(hashToken('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('treats an empty string and undefined as not a token', () => {
    expect(isTokenShape('')).toBe(false);
    expect(isTokenShape(undefined)).toBe(false);
  });
});
