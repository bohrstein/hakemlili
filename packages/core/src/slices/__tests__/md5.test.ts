import { describe, expect, it } from 'vitest';
import { compareBytes, md5Hash, md5Hex } from '../md5';

describe('md5Hex', () => {
  it('gives the digests of RFC 1321', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('a')).toBe('0cc175b9c0f1b6a831c399e269772661');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0');
    expect(md5Hex('abcdefghijklmnopqrstuvwxyz')).toBe('c3fcd3d76192e4007dfb496cca67e13b');
    expect(md5Hex('12345678901234567890123456789012345678901234567890123456789012345678901234567890')).toBe('57edf4a22be3c955ac49da2e2107b67a');
  });

  it('hashes the UTF-8 bytes, as Postgres does on a UTF-8 database', () => {
    // From Postgres 15, UTF8: select md5('çığ')
    expect(md5Hex('çığ')).toBe('17a2ea8b0898a42ced8987a276ca7a0a');
    expect(md5Hex('a'.repeat(55))).toHaveLength(32);
    expect(md5Hex('a'.repeat(56))).not.toBe(md5Hex('a'.repeat(55)));
  });
});

describe('md5Hash', () => {
  it('is the first 32 bits of the digest', () => {
    expect(md5Hash('abc')).toBe(0x90015098);
  });
});

describe('compareBytes', () => {
  it('orders by UTF-8 bytes, as COLLATE "C" does', () => {
    expect(compareBytes('a', 'b')).toBeLessThan(0);
    expect(compareBytes('B', 'a')).toBeLessThan(0);
    expect(compareBytes('ab', 'a')).toBeGreaterThan(0);
    expect(compareBytes('x', 'x')).toBe(0);
    // An emoji (four bytes) sorts after a private-use character (three bytes) by bytes, though before it by UTF-16.
    expect(compareBytes('\u{1F600}', '')).toBeGreaterThan(0);
    expect('\u{1F600}' < '').toBe(true);
  });
});
