import { describe, expect, it } from 'vitest';
import { parseCsv, parseInstant, toCsv } from '../csv';

describe('parity: review desk', () => {
  it('quotes commas, quotes and newlines and joins arrays', () => {
    const csv = toCsv([{ id: 'a', notes: 'good, "sharp"\nend', focus_points: ['hands', 'physics'] }]);
    expect(csv).toBe('id,notes,focus_points\na,"good, ""sharp""\nend",hands; physics\n');
  });
});

describe('csv in general', () => {
  it('gives an empty string for no rows', () => {
    expect(toCsv([])).toBe('');
  });

  it('uses the union of keys as columns and leaves missing values empty', () => {
    expect(toCsv([{ a: 1 }, { b: 2 }])).toBe('a,b\n1,\n,2\n');
  });

  it('writes null and undefined as empty and objects as JSON', () => {
    expect(toCsv([{ a: null, b: undefined, c: { x: 1 } }])).toBe('a,b,c\n,,"{""x"":1}"\n');
  });
});

describe('parseInstant', () => {
  it('reads the ways Postgres and Supabase write a timestamp', () => {
    const expected = Date.UTC(2026, 9, 1, 9, 0, 0, 123);
    expect(parseInstant('2026-10-01T09:00:00.123456+00:00')).toBe(expected);
    expect(parseInstant('2026-10-01 12:00:00.123+03')).toBe(expected);
    expect(parseInstant('2026-10-01T09:00:00.123Z')).toBe(expected);
    expect(parseInstant('2026-10-01 05:30:00.123-0330')).toBe(expected);
  });

  it('refuses a time without an offset and anything that is not one', () => {
    for (const value of ['2026-10-01T09:00:00', '2026-10-01', 'yesterday', 1_700_000_000, null]) expect(parseInstant(value)).toBeNull();
  });
});

describe('parseCsv', () => {
  it('reads quoted fields with commas, doubled quotes and line breaks, and a byte-order mark', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"two\nlines",\n')).toEqual([
      { a: 'x, y', b: 'say "hi"' },
      { a: 'two\nlines', b: '' },
    ]);
  });
});
