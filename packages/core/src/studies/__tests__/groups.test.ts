import { describe, expect, it } from 'vitest';
import { balanceValue, planGroups } from '../groups';
import { planTasks, type StudyItem } from '../tasks';

const FAMILIES = ['ugc', 'product', 'cinematic'];
const items: StudyItem[] = Array.from({ length: 250 }, (_, i) => ({
  id: `p-${String(i).padStart(3, '0')}`,
  case: null,
  variant: null,
  inputRoles: [],
  fields: { family: FAMILIES[i % 3], duration_s: (i % 4) + 1 },
}));
const tasks = planTasks(items, { layout: 'single', seed: 'nov-1' }).tasks;

describe('planGroups', () => {
  it('deals every task once into groups that differ in size by one at most, numbered from 1', () => {
    const dealt = planGroups(tasks, items, { size: 100 }, 'nov-1');
    expect(dealt.map((d) => d.seq).sort((a, b) => a - b)).toEqual(tasks.map((t) => t.seq));
    const sizes = [1, 2, 3].map((g) => dealt.filter((d) => d.group === g).length);
    expect(sizes).toEqual([84, 83, 83]);
    for (const g of [1, 2, 3]) expect(dealt.filter((d) => d.group === g).map((d) => d.position)).toEqual(Array.from({ length: sizes[g - 1] as number }, (_, i) => i + 1));
  });

  it('is fixed by the grouping\'s seed, or the study\'s when the grouping has none', () => {
    const own = planGroups(tasks, items, { size: 100, seed: 'g-1' }, 'nov-1');
    expect(planGroups(tasks, items, { size: 100, seed: 'g-1' }, 'other')).toEqual(own);
    expect(planGroups(tasks, items, { size: 100 }, 'g-1')).toEqual(own);
    expect(planGroups(tasks, items, { size: 100, seed: 'g-2' }, 'nov-1')).not.toEqual(own);
  });

  it('gives every group the same mix of the balanced field, give or take one', () => {
    const dealt = planGroups(tasks, items, { size: 50, balance_by: ['family'] }, 'nov-1');
    const familyOf = new Map(tasks.map((t) => [t.seq, items.find((i) => i.id === t.items[0])?.fields.family]));
    for (const family of FAMILIES) {
      const counts = [1, 2, 3, 4, 5].map((g) => dealt.filter((d) => d.group === g && familyOf.get(d.seq) === family).length);
      expect(Math.max(...counts) - Math.min(...counts), family).toBeLessThanOrEqual(1);
    }
  });

  it('reads the balanced field from the item in slot a of a pair', () => {
    // Twenty cases, so a deal that read slot b (the same value everywhere) would not balance by luck.
    const pairs: StudyItem[] = Array.from({ length: 20 }, (_, c) => c).flatMap((c) => [
      { id: `c${c}-a`, case: `c${c}`, variant: 'model-a', inputRoles: [], fields: { family: c % 2 ? 'ugc' : 'product' } },
      { id: `c${c}-b`, case: `c${c}`, variant: 'model-b', inputRoles: [], fields: { family: 'ignored' } },
    ]);
    const pairTasks = planTasks(pairs, { layout: 'pair', pairing: { compare: ['model-a', 'model-b'] }, seed: 's' }).tasks;
    const dealt = planGroups(pairTasks, pairs, { size: 2, balance_by: ['family'] }, 's');
    const familyOfSeq = new Map(pairTasks.map((t) => [t.seq, pairs.find((i) => i.id === t.items[0])?.fields.family]));
    // Ten groups of two, each with one ugc and one product case.
    for (let g = 1; g <= 10; g += 1) expect(dealt.filter((d) => d.group === g).map((d) => familyOfSeq.get(d.seq)).sort()).toEqual(['product', 'ugc']);
  });

  it('orders the balanced values by their bytes, as the database does', () => {
    // An emoji sorts before U+FF5E by UTF-16 units and after it by UTF-8 bytes.
    const two: StudyItem[] = [
      { id: 'x', case: null, variant: null, inputRoles: [], fields: { mood: '\u{1F600}' } },
      { id: 'y', case: null, variant: null, inputRoles: [], fields: { mood: '\uFF5E' } },
    ];
    const twoTasks = planTasks(two, { layout: 'single', seed: 's' }).tasks;
    const dealt = planGroups(twoTasks, two, { size: 1, balance_by: ['mood'] }, 's');
    const seqOf = (id: string) => twoTasks.find((t) => t.key === id)?.seq;
    expect(dealt.find((d) => d.group === 1)?.seq).toBe(seqOf('y'));
  });

  it('orders a field\'s value as text: a number or true/false by its text, anything else as empty', () => {
    expect(balanceValue('ugc')).toBe('ugc');
    expect(balanceValue(8)).toBe('8');
    expect(balanceValue(2.5)).toBe('2.5');
    expect(balanceValue(false)).toBe('false');
    expect(balanceValue(['a'])).toBe('');
    expect(balanceValue(null)).toBe('');
    expect(balanceValue(undefined)).toBe('');
  });
});
