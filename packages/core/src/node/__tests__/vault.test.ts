import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { open, seal } from '../vault';

const KEY = randomBytes(32).toString('base64');
const PAGE = '<!DOCTYPE html><title>Report</title>' + 'x'.repeat(10_000);

describe('parity: eval-share', () => {
  it('opens what it sealed, and the sealed text does not contain the page', () => {
    const sealed = seal(PAGE, 'report-2026-11', KEY);
    expect(sealed.startsWith('v1.')).toBe(true);
    expect(sealed).not.toContain('Report');
    expect(open(sealed, 'report-2026-11', KEY)).toBe(PAGE);
  });

  it('refuses another slug, another key and any change to the sealed text', () => {
    const sealed = seal(PAGE, 'report-2026-11', KEY);
    expect(() => open(sealed, 'report-2026-12', KEY)).toThrow();
    expect(() => open(sealed, 'report-2026-11', randomBytes(32).toString('base64'))).toThrow();
    const [v, iv, tag, data] = sealed.split('.');
    const flipped = data.slice(0, 10) + (data[10] === 'A' ? 'B' : 'A') + data.slice(11);
    expect(() => open([v, iv, tag, flipped].join('.'), 'report-2026-11', KEY)).toThrow();
    expect(() => open('not sealed', 'report-2026-11', KEY)).toThrow(/not a sealed report/);
  });

  it('wants a 32-byte key', () => {
    expect(() => seal(PAGE, 'report-2026-11', randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
    expect(() => seal(PAGE, 'report-2026-11', '')).toThrow(/32 bytes/);
  });
});

describe('vault in general', () => {
  it('seals the same page differently each time', () => {
    expect(seal(PAGE, 's', KEY)).not.toBe(seal(PAGE, 's', KEY));
  });

  it('round-trips an empty page and non-ASCII text', () => {
    expect(open(seal('', 's', KEY), 's', KEY)).toBe('');
    expect(open(seal('çğıöşü ✓', 's', KEY), 's', KEY)).toBe('çğıöşü ✓');
  });

  it('has four dot-separated parts of url-safe text', () => {
    const parts = seal(PAGE, 's', KEY).split('.');
    expect(parts).toHaveLength(4);
    for (const p of parts) expect(p).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('refuses a sealed text with a part missing or a wrong version', () => {
    const [, iv, tag, data] = seal(PAGE, 's', KEY).split('.');
    expect(() => open(['v2', iv, tag, data].join('.'), 's', KEY)).toThrow(/not a sealed report/);
    expect(() => open(['v1', iv, tag].join('.'), 's', KEY)).toThrow(/not a sealed report/);
  });
});
