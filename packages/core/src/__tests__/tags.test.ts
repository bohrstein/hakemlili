import { describe, expect, it } from 'vitest';
import { addTag, normalizeTag, suggest } from '../tags';

describe('parity: review desk', () => {
  it('keeps tags lower case with single spaces so one idea groups under one tag', () => {
    expect(normalizeTag('  Lip   Sync ')).toBe('lip sync');
    expect(addTag(['lip sync'], 'Lip sync')).toEqual(['lip sync']);
  });

  it('suggests tags that start with the text first, then ones containing it, without the ones already taken', () => {
    const all = [
      { tag: 'hands', uses: 9 },
      { tag: 'text rendering', uses: 5 },
      { tag: 'hand-object contact', uses: 3 },
      { tag: 'background hands', uses: 1 },
    ];
    expect(suggest(all, 'han', [])).toEqual(['hands', 'hand-object contact', 'background hands']);
    expect(suggest(all, 'han', ['hands'])).toEqual(['hand-object contact', 'background hands']);
    expect(suggest(all, '', [], 2)).toEqual(['hands', 'text rendering']);
  });
});

describe('tags in general', () => {
  it('cuts a tag at sixty characters', () => {
    expect(normalizeTag('x'.repeat(100))).toHaveLength(60);
  });

  it('ignores a tag that is only whitespace', () => {
    expect(addTag(['a'], '   ')).toEqual(['a']);
  });

  it('appends a new tag after the existing ones', () => {
    expect(addTag(['a'], 'B')).toEqual(['a', 'b']);
  });
});
