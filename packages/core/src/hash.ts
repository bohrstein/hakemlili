/**
 * FNV-1a, 32 bit: a stable string hash for dealing. It reads UTF-16 code units, not bytes, and it is not md5: a SQL
 * dealer that must reproduce a TypeScript deal needs the same function on both sides.
 */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
