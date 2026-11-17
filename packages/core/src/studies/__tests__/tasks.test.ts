import { describe, expect, it } from 'vitest';
import { compareBytes, md5Hex } from '../../slices/md5';
import { planTasks, type StudyItem } from '../tasks';

const item = (id: string, over: Partial<StudyItem> = {}): StudyItem => ({ id, case: null, variant: null, inputRoles: [], fields: {}, ...over });
const shuffled = <T>(list: readonly T[]) => [...list].reverse();

describe('planTasks, single', () => {
  const items = ['p-1', 'p-2', 'p-3', 'p-4', 'p-5'].map((id) => item(id));

  it('makes one task per item, in the order of md5(seed:id), numbered from 1', () => {
    const plan = planTasks(items, { layout: 'single', seed: 'nov-1' });
    const expected = [...items].map((i) => i.id).sort((a, b) => compareBytes(md5Hex(`nov-1:${a}`), md5Hex(`nov-1:${b}`)));
    expect(plan.tasks.map((t) => t.items)).toEqual(expected.map((id) => [id]));
    expect(plan.tasks.map((t) => t.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(plan.tasks.map((t) => t.key)).toEqual(expected);
    expect(plan.report).toEqual({ noCase: 0, otherVariant: 0, missingPartner: 0, ambiguous: 0, noReference: 0 });
  });

  it('gives the same tasks for the same seed whatever order the items come in, and another order for another seed', () => {
    const plan = planTasks(items, { layout: 'single', seed: 'nov-1' });
    expect(planTasks(shuffled(items), { layout: 'single', seed: 'nov-1' })).toEqual(plan);
    expect(planTasks(items, { layout: 'single', seed: 'dec-7' }).tasks.map((t) => t.key)).not.toEqual(plan.tasks.map((t) => t.key));
    // No seed is a seed too: the empty one.
    expect(planTasks(items, { layout: 'single', seed: '' })).toEqual(planTasks(shuffled(items), { layout: 'single', seed: '' }));
  });

  it('makes no task for an item without the pinned input, and counts it', () => {
    const withRef = [item('a', { inputRoles: ['prompt', 'reference'] }), item('b', { inputRoles: ['prompt'] }), item('c', { inputRoles: ['reference'] })];
    const plan = planTasks(withRef, { layout: 'single', referenceRole: 'reference', seed: 's' });
    expect(plan.tasks.map((t) => t.key).sort()).toEqual(['a', 'c']);
    expect(plan.report.noReference).toBe(1);
  });
});

describe('planTasks, pair', () => {
  const items = [
    item('c1-a', { case: 'c1', variant: 'model-a' }),
    item('c1-b', { case: 'c1', variant: 'model-b' }),
    item('c1-c', { case: 'c1', variant: 'model-c' }),
    item('c2-a', { case: 'c2', variant: 'model-a' }),
    item('c2-b', { case: 'c2', variant: 'model-b' }),
    // c3 has no model-b: a missing partner.
    item('c3-a', { case: 'c3', variant: 'model-a' }),
    // c4 has model-a twice: which one meets model-b cannot be told.
    item('c4-a1', { case: 'c4', variant: 'model-a' }),
    item('c4-a2', { case: 'c4', variant: 'model-a' }),
    item('c4-b', { case: 'c4', variant: 'model-b' }),
    // No case, and no variant.
    item('lone', { variant: 'model-a' }),
    item('c2-x', { case: 'c2' }),
  ];

  it('puts the first compared variant in slot a and the second in slot b, one task per case', () => {
    const plan = planTasks(items, { layout: 'pair', pairing: { compare: ['model-b', 'model-a'] }, seed: 's' });
    expect(plan.tasks.map((t) => t.items).sort()).toEqual([
      ['c1-b', 'c1-a'],
      ['c2-b', 'c2-a'],
    ]);
    expect(plan.tasks.find((t) => t.items[0] === 'c1-b')?.key).toBe('c1-b\nc1-a');
  });

  it('counts what cannot take part instead of dropping it: no case, another variant, a missing partner, an ambiguous case', () => {
    const plan = planTasks(items, { layout: 'pair', pairing: { compare: ['model-a', 'model-b'] }, seed: 's' });
    // model-c is not compared and c2-x has no variant; c3 lacks model-b; c4 has two of model-a.
    expect(plan.report).toEqual({ noCase: 1, otherVariant: 2, missingPartner: 1, ambiguous: 1, noReference: 0 });
    // A case missing a partner and having two of the other variant is ambiguous, not missing a partner.
    const twice = [item('x1', { case: 'x', variant: 'model-a' }), item('x2', { case: 'x', variant: 'model-a' })];
    expect(planTasks(twice, { layout: 'pair', pairing: { compare: ['model-a', 'model-b'] }, seed: 's' }).report).toMatchObject({ ambiguous: 1, missingPartner: 0 });
  });

  it('meets every two variants of a case with all_pairs, the smaller variant by bytes in slot a', () => {
    const three = [item('1', { case: 'k', variant: 'a' }), item('2', { case: 'k', variant: 'B' }), item('3', { case: 'k', variant: 'Ç' }), item('4', { case: 'm', variant: 'a' })];
    const plan = planTasks(three, { layout: 'pair', pairing: { all_pairs: true }, seed: 's' });
    // Bytes: "B" < "a" < "Ç".
    expect(plan.tasks.map((t) => t.items).sort()).toEqual([
      ['1', '3'],
      ['2', '1'],
      ['2', '3'],
    ]);
    expect(plan.report).toEqual({ noCase: 0, otherVariant: 0, missingPartner: 1, ambiguous: 0, noReference: 0 });
    expect(planTasks(items, { layout: 'pair', pairing: { all_pairs: true }, seed: 's' }).report).toEqual({ noCase: 1, otherVariant: 1, missingPartner: 1, ambiguous: 1, noReference: 0 });
  });

  it('asks both items of a pair for the pinned input', () => {
    const refs = [
      item('r1-a', { case: 'r1', variant: 'model-a', inputRoles: ['reference'] }),
      item('r1-b', { case: 'r1', variant: 'model-b', inputRoles: ['reference'] }),
      item('r2-a', { case: 'r2', variant: 'model-a', inputRoles: ['reference'] }),
      item('r2-b', { case: 'r2', variant: 'model-b' }),
    ];
    const plan = planTasks(refs, { layout: 'pair', pairing: { compare: ['model-a', 'model-b'] }, referenceRole: 'reference', seed: 's' });
    expect(plan.tasks.map((t) => t.key)).toEqual(['r1-a\nr1-b']);
    expect(plan.report.noReference).toBe(1);
  });

  it('orders pairs by md5 of their key and does not depend on the order of the items', () => {
    const plan = planTasks(items, { layout: 'pair', pairing: { all_pairs: true }, seed: 'nov-1' });
    const keys = plan.tasks.map((t) => t.key);
    expect(keys).toEqual([...keys].sort((a, b) => compareBytes(md5Hex(`nov-1:${a}`), md5Hex(`nov-1:${b}`))));
    expect(planTasks(shuffled(items), { layout: 'pair', pairing: { all_pairs: true }, seed: 'nov-1' })).toEqual(plan);
  });
});

describe('planTasks, set', () => {
  const variants = ['m1', 'm2', 'm3'];
  const cased = (c: string, v: string, over: Partial<StudyItem> = {}) => item(`${c}-${v}`, { case: c, variant: v, ...over });
  const items = [...['c1', 'c2', 'c3'].flatMap((c) => variants.map((v) => cased(c, v))), cased('c4', 'm1'), cased('c4', 'm2'), cased('c5', 'm1'), cased('c5', 'm1b', { variant: 'other' }), item('loose')];

  it('makes one task per case that has every compared variant, each in the slot of its place in the list', () => {
    const plan = planTasks(items, { layout: 'set', pairing: { compare: ['m2', 'm3', 'm1'] }, seed: 's' });
    expect(plan.tasks.map((t) => t.items).sort()).toEqual([
      ['c1-m2', 'c1-m3', 'c1-m1'],
      ['c2-m2', 'c2-m3', 'c2-m1'],
      ['c3-m2', 'c3-m3', 'c3-m1'],
    ]);
    expect(plan.tasks[0]?.key).toBe(plan.tasks[0]?.items.join('\n'));
    // c4 lacks m3, c5 has only m1 of the three; one item of another variant, one without a case.
    expect(plan.report).toEqual({ noCase: 1, otherVariant: 1, missingPartner: 2, ambiguous: 0, noReference: 0 });
    expect(planTasks(shuffled(items), { layout: 'set', pairing: { compare: ['m2', 'm3', 'm1'] }, seed: 's' })).toEqual(plan);
  });

  it('counts a case with two items of one variant as ambiguous, and a task without the pinned input', () => {
    const twice = [...items, cased('c1', 'm1', { id: 'c1-m1-again' })];
    expect(planTasks(twice, { layout: 'set', pairing: { compare: variants }, seed: 's' }).report).toMatchObject({ ambiguous: 1 });
    const refs = ['c1', 'c2'].flatMap((c) => variants.map((v) => cased(c, v, { inputRoles: c === 'c1' || v !== 'm3' ? ['reference'] : [] })));
    const plan = planTasks(refs, { layout: 'set', pairing: { compare: variants }, referenceRole: 'reference', seed: 's' });
    expect(plan.tasks.map((t) => t.items)).toEqual([['c1-m1', 'c1-m2', 'c1-m3']]);
    expect(plan.report.noReference).toBe(1);
  });
});
