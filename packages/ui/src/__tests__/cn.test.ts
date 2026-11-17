import { describe, expect, it } from 'vitest';
import { cn } from '../cn';

describe('cn', () => {
  it('joins class names and drops what is falsy', () => {
    expect(cn('a', false, null, undefined, 'b', { c: true, d: false })).toBe('a b c');
  });

  it('lets the later class win when two set the same property', () => {
    expect(cn('px-3 text-sm', 'px-5')).toBe('text-sm px-5');
  });

  it('knows our colour tokens as colours, so a caller can recolour a component', () => {
    expect(cn('bg-surface text-muted', 'bg-mark')).toBe('text-muted bg-mark');
    expect(cn('border-line-strong', 'border-bad')).toBe('border-bad');
    expect(cn('text-ink', 'text-on-primary')).toBe('text-on-primary');
  });
});
