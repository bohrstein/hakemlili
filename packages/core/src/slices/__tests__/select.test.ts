import { describe, expect, it } from 'vitest';
import { md5Hex } from '../md5';
import { fieldMatches, selectSlice, type SliceItem } from '../select';

const item = (id: string, over: Partial<SliceItem> = {}): SliceItem => ({ id, case: null, variant: null, importLabel: null, fields: {}, ...over });

describe('fieldMatches', () => {
  it('matches a value, one of several values, an element of a list, and null for missing', () => {
    expect(fieldMatches({ family: 'ugc' }, 'family', 'ugc')).toBe(true);
    expect(fieldMatches({ family: 'ugc' }, 'family', ['product', 'ugc'])).toBe(true);
    expect(fieldMatches({ family: 'ugc' }, 'family', 'UGC')).toBe(false);
    expect(fieldMatches({ tags: ['a', 'b'] }, 'tags', 'b')).toBe(true);
    expect(fieldMatches({ tags: ['a', 'b'] }, 'tags', ['c'])).toBe(false);
    expect(fieldMatches({}, 'family', null)).toBe(true);
    expect(fieldMatches({ family: null }, 'family', [null, 'ugc'])).toBe(true);
    expect(fieldMatches({}, 'family', 'ugc')).toBe(false);
  });

  it('never matches across types: the number 8 is not the text "8", nor true', () => {
    expect(fieldMatches({ duration: 8 }, 'duration', 8)).toBe(true);
    expect(fieldMatches({ duration: 8 }, 'duration', '8')).toBe(false);
    expect(fieldMatches({ flag: true }, 'flag', 1)).toBe(false);
  });
});

describe('selectSlice', () => {
  const items = [
    item('p-3', { case: 'c-2', variant: 'model-a', importLabel: 'Kasım', fields: { family: 'ugc' } }),
    item('p-1', { case: 'c-1', variant: 'model-a', importLabel: 'Ekim', fields: { family: 'product' } }),
    item('p-2', { case: 'c-1', variant: 'model-b', importLabel: 'Kasım', fields: { family: 'ugc' } }),
    item('p-4', { case: 'c-2', variant: 'model-b', importLabel: 'Kasım', fields: { family: 'ugc', tags: ['x'] } }),
    item('p-5', { variant: 'model-a', fields: { family: 'ugc' } }),
  ];

  it('takes every item in id order without a filter', () => {
    expect(selectSlice(items, {})).toEqual(['p-1', 'p-2', 'p-3', 'p-4', 'p-5']);
  });

  it('keeps the items every filter matches', () => {
    expect(selectSlice(items, { where: { family: 'ugc' }, imports: ['Kasım'] })).toEqual(['p-2', 'p-3', 'p-4']);
    expect(selectSlice(items, { variants: ['model-b'], where: { tags: 'x' } })).toEqual(['p-4']);
  });

  it('takes an explicit list of ids, ignoring the rest, in id order whatever order they come in', () => {
    // p-3 comes before p-1 among the items, and the list has them the other way round: only sorting gives this.
    expect(selectSlice(items, { ids: ['p-5', 'p-1', 'nope', 'p-3'], variants: ['model-b'] })).toEqual(['p-1', 'p-3', 'p-5']);
  });

  it('samples by a seeded rank of the case, so the same seed gives the same sample, in any input order', () => {
    const definition = { sample: { size: 3, seed: 'nov-1' } };
    const first = selectSlice(items, definition);
    expect(first).toHaveLength(3);
    expect(selectSlice([...items].reverse(), definition)).toEqual(first);
    const rank = (key: string) => md5Hex(`nov-1:${key}`);
    const expected = [...items].sort((a, b) => {
      const x = rank(a.case ?? a.id);
      const y = rank(b.case ?? b.id);
      return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1;
    });
    expect(first).toEqual(expected.slice(0, 3).map((i) => i.id));
  });

  it('keeps the items of a case together, and with perVariant takes the same cases from each variant', () => {
    const many = Array.from({ length: 40 }, (_, i) => [
      item(`a-${String(i).padStart(2, '0')}`, { case: `c-${i}`, variant: 'model-a' }),
      item(`b-${String(i).padStart(2, '0')}`, { case: `c-${i}`, variant: 'model-b' }),
    ]).flat();
    const picked = selectSlice(many, { sample: { size: 5, seed: 'x', perVariant: true } });
    const cases = (prefix: string) => picked.filter((id) => id.startsWith(prefix)).map((id) => id.slice(2)).sort();
    expect(picked).toHaveLength(10);
    expect(cases('a-')).toEqual(cases('b-'));
  });

  it('gives a different sample for a different seed', () => {
    const many = Array.from({ length: 50 }, (_, i) => item(`p-${i}`));
    expect(selectSlice(many, { sample: { size: 10, seed: 'one' } })).not.toEqual(selectSlice(many, { sample: { size: 10, seed: 'two' } }));
  });
});
