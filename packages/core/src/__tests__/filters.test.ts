import { describe, expect, it } from 'vitest';
import { NONE, activeFilterCount, matchesFilters, parseFilters, serializeFilters, toggleValue } from '../filters';

describe('parity: review desk', () => {
  const KEYS = ['family', 'mode', 'hard_case'];

  it('round-trips through the query string', () => {
    const values = { family: ['family-a', 'family-b'], mode: ['r2v'] };
    expect(parseFilters(serializeFilters(values, KEYS), KEYS)).toEqual(values);
  });

  it('ignores keys it was not told about and empty values', () => {
    expect(parseFilters(new URLSearchParams('colour=red&family='), KEYS)).toEqual({});
  });

  it('toggles a value on and off and drops an empty key', () => {
    const on = toggleValue({}, 'mode', 't2v');
    expect(on.mode).toEqual(['t2v']);
    expect(toggleValue(on, 'mode', 't2v')).toEqual({});
  });

  describe('matching', () => {
    const item = { family: 'nature', hard_case: null, mode: 't2v' };

    it('treats "(none)" as an empty label', () => {
      expect(matchesFilters(item, { hard_case: [NONE] })).toBe(true);
      expect(matchesFilters(item, { hard_case: ['hands'] })).toBe(false);
    });

    it('needs every filtered label to match', () => {
      expect(matchesFilters(item, { family: ['nature'], mode: ['t2v', 'r2v'] })).toBe(true);
      expect(matchesFilters(item, { family: ['nature'], mode: ['r2v'] })).toBe(false);
    });
  });
});

describe('filters over arbitrary fields', () => {
  it('reads and writes whatever field keys it is given', () => {
    const keys = ['language', 'length_bucket'];
    const params = new URLSearchParams('language=tr,en&length_bucket=short&ignored=1');
    expect(parseFilters(params, keys)).toEqual({ language: ['tr', 'en'], length_bucket: ['short'] });
    expect(serializeFilters({ language: ['tr', 'en'], length_bucket: ['short'] }).toString()).toBe('language=tr%2Cen&length_bucket=short');
  });

  it('trims and de-duplicates values from the address', () => {
    expect(parseFilters(new URLSearchParams('k=a, b ,a,,b'), ['k'])).toEqual({ k: ['a', 'b'] });
  });

  it('writes keys in the order it is given and leaves out empty ones', () => {
    expect(serializeFilters({ b: ['2'], a: ['1'], c: [] }, ['a', 'b', 'c']).toString()).toBe('a=1&b=2');
  });

  it('does not touch the filters it toggles', () => {
    const before = { mode: ['t2v'] };
    toggleValue(before, 'mode', 'r2v');
    expect(before).toEqual({ mode: ['t2v'] });
    expect(toggleValue(before, 'mode', 'r2v')).toEqual({ mode: ['t2v', 'r2v'] });
  });

  it('counts every selected value across fields', () => {
    expect(activeFilterCount({})).toBe(0);
    expect(activeFilterCount({ a: ['1', '2'], b: ['3'] })).toBe(3);
  });

  it('matches everything when nothing is filtered', () => {
    expect(matchesFilters({ a: 1 }, {})).toBe(true);
  });

  it('compares numbers and booleans by their text', () => {
    expect(matchesFilters({ n: 3, ok: false }, { n: ['3'], ok: ['false'] })).toBe(true);
  });

  it('treats a missing field and an empty string as "(none)"', () => {
    expect(matchesFilters({}, { missing: [NONE] })).toBe(true);
    expect(matchesFilters({ blank: '' }, { blank: [NONE] })).toBe(true);
    expect(matchesFilters({ blank: 'x' }, { blank: [NONE] })).toBe(false);
  });

  it('matches a field that holds one of several wanted values, including "(none)" next to a real one', () => {
    expect(matchesFilters({ k: null }, { k: ['a', NONE] })).toBe(true);
    expect(matchesFilters({ k: 'a' }, { k: ['a', NONE] })).toBe(true);
    expect(matchesFilters({ k: 'b' }, { k: ['a', NONE] })).toBe(false);
  });
});

describe('list fields', () => {
  it('matches a list field when any of its elements is wanted', () => {
    const item = { tags: ['outdoor', 'night'], family: 'ugc' };
    expect(matchesFilters(item, { tags: ['night'] })).toBe(true);
    expect(matchesFilters(item, { tags: ['indoor', 'outdoor'] })).toBe(true);
    expect(matchesFilters(item, { tags: ['indoor'] })).toBe(false);
    expect(matchesFilters(item, { tags: ['night'], family: ['other'] })).toBe(false);
  });

  it('treats an empty list like an empty field', () => {
    expect(matchesFilters({ tags: [] }, { tags: [NONE] })).toBe(true);
    expect(matchesFilters({ tags: [null, ''] }, { tags: [NONE] })).toBe(true);
    expect(matchesFilters({ tags: [] }, { tags: ['night'] })).toBe(false);
    expect(matchesFilters({ tags: ['night'] }, { tags: [NONE] })).toBe(false);
  });

  it('compares numbers and booleans by their text', () => {
    expect(matchesFilters({ duration_s: 8, has_audio: true }, { duration_s: ['8'], has_audio: ['true'] })).toBe(true);
  });
});
