import { describe, expect, it } from 'vitest';
import type { SliceDefinition } from '@hakemli/core';
import { summarizeSlice } from '../sliceSummary';

const labels = {
  where: 'Alanlar',
  variants: 'Varyantlar',
  imports: 'Partiler',
  sample: 'Örneklem',
  sampleItem: ({ size, seed, perVariant }: { size: number; seed: string; perVariant: boolean }) => (perVariant ? `${size} / varyant · ${seed}` : `${size} (seed: ${seed})`),
  ids: 'Kimlikler',
  empty: 'Tüm öğeler',
};

describe('summarizeSlice', () => {
  it('shows one "empty" entry for an open slice', () => {
    expect(summarizeSlice({}, labels)).toEqual([{ kind: 'empty', label: 'Tüm öğeler', value: '' }]);
  });

  it('shows ids alone when an id list is given', () => {
    const def: SliceDefinition = { ids: ['a', 'b', 'c'], where: { topic: 'kargo' } };
    expect(summarizeSlice(def, labels)).toEqual([{ kind: 'ids', label: 'Kimlikler', value: '3' }]);
  });

  it('summarizes where, variants, imports and sample in that order', () => {
    const def: SliceDefinition = {
      where: { topic: ['kargo', 'iade'], language: 'tr' },
      variants: ['model-a', 'model-b'],
      imports: ['destek-v2'],
      sample: { size: 50, seed: '2026-11-23' },
    };
    const entries = summarizeSlice(def, labels);
    expect(entries.map((e) => e.kind)).toEqual(['where', 'where', 'variants', 'imports', 'sample']);
    expect(entries[0]).toEqual({ kind: 'where', label: 'topic', value: 'kargo, iade' });
    expect(entries[1]).toEqual({ kind: 'where', label: 'language', value: 'tr' });
    expect(entries[2]).toEqual({ kind: 'variants', label: 'Varyantlar', value: 'model-a, model-b' });
    expect(entries[3]).toEqual({ kind: 'imports', label: 'Partiler', value: 'destek-v2' });
    expect(entries[4]).toEqual({ kind: 'sample', label: 'Örneklem', value: '50 (seed: 2026-11-23)' });
  });

  it('truncates long value lists with +N', () => {
    const def: SliceDefinition = { where: { topic: ['a', 'b', 'c', 'd', 'e'] } };
    expect(summarizeSlice(def, labels)[0]).toEqual({ kind: 'where', label: 'topic', value: 'a, b, c, +2' });
  });

  it('labels perVariant sampling with the dedicated formatter', () => {
    const def: SliceDefinition = { sample: { size: 20, seed: 'x', perVariant: true } };
    expect(summarizeSlice(def, labels)[0]).toEqual({ kind: 'sample', label: 'Örneklem', value: '20 / varyant · x' });
  });

  it('skips empty where values', () => {
    const def: SliceDefinition = { where: { topic: [] }, variants: ['model-a'] };
    expect(summarizeSlice(def, labels)).toEqual([{ kind: 'variants', label: 'Varyantlar', value: 'model-a' }]);
  });
});
