import { describe, expect, it } from 'vitest';
import { DIFF_MAX_WORDS, wordDiff, words } from '../textDiff';

const join = (pieces: { text: string }[]) => pieces.map((p) => p.text).join('');

describe('words', () => {
  it('keeps each word with the whitespace after it, and leading whitespace on its own', () => {
    expect(words('  bir iki\nüç ')).toEqual(['  ', 'bir ', 'iki\n', 'üç ']);
    expect(words('')).toEqual([]);
  });
});

describe('wordDiff', () => {
  it('marks the words only one side has', () => {
    const diff = wordDiff('Siparişiniz yarın kargoya verilecek.', 'Siparişiniz bugün kargoya verildi.');
    expect(diff.a).toEqual([
      { kind: 'same', text: 'Siparişiniz ' },
      { kind: 'only', text: 'yarın ' },
      { kind: 'same', text: 'kargoya ' },
      { kind: 'only', text: 'verilecek.' },
    ]);
    expect(diff.b).toEqual([
      { kind: 'same', text: 'Siparişiniz ' },
      { kind: 'only', text: 'bugün ' },
      { kind: 'same', text: 'kargoya ' },
      { kind: 'only', text: 'verildi.' },
    ]);
  });

  it('gives back each side exactly when its pieces are joined', () => {
    const a = 'def add(a, b):\n    return a + b\n';
    const b = 'def add(x, y):\n    return x + y\n';
    const diff = wordDiff(a, b);
    expect(join(diff.a)).toBe(a);
    expect(join(diff.b)).toBe(b);
  });

  it('treats a word followed by different whitespace as the same word', () => {
    expect(wordDiff('a b', 'a\nb').a.every((p) => p.kind === 'same')).toBe(true);
  });

  it('shows very long texts without comparing them', () => {
    const long = 'kelime '.repeat(DIFF_MAX_WORDS + 1);
    expect(wordDiff(long, 'kısa')).toEqual({ a: [{ kind: 'same', text: long }], b: [{ kind: 'same', text: 'kısa' }], compared: false });
  });

  it('handles an empty side', () => {
    expect(wordDiff('', 'yeni metin')).toEqual({ a: [], b: [{ kind: 'only', text: 'yeni metin' }], compared: true });
  });
});
