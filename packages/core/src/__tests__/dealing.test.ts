import { describe, expect, it } from 'vitest';
import { dealGroups, type DealCard, type Dealt } from '../dealing';
import { fnv1a } from '../hash';
import { compareBytes } from '../slices/md5';

const MODES = ['t2v', 'i2v', 'r2v', 'extend', 'edit', 'flf'];

function cards(n: number): DealCard[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `card-${i}`,
    fields: {
      track: i % 3 === 0 ? 'alpha' : 'beta',
      mode: MODES[(i * 7) % MODES.length],
      family: i % 5 === 0 ? null : `family-${i % 4}`,
    },
  }));
}

const plainIds = (n: number): DealCard[] => Array.from({ length: n }, (_, i) => ({ id: `item-${i.toString(36)}-t0` }));

function groupSizes(dealt: Dealt[]): Map<number, number> {
  const sizes = new Map<number, number>();
  for (const d of dealt) sizes.set(d.group, (sizes.get(d.group) ?? 0) + 1);
  return sizes;
}

/** The Review Desk's board dealer as it was written (letters become numbers), as an independent reference. */
function referenceBoardDeal(deck: DealCard[], seed: string, size: number): Dealt[] {
  const groups = 26;
  const n = groups * size;
  const key = (salt: string, id: string) => fnv1a(`${seed}:${salt}${id}`);
  const text = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').localeCompare(b ?? '');
  const f = (c: DealCard, k: string) => c.fields?.[k];
  const sample = [...deck].sort((a, b) => key('', a.id) - key('', b.id) || text(a.id, b.id)).slice(0, n);
  const sorted = sample.sort(
    (a, b) =>
      text(f(a, 'track'), f(b, 'track')) ||
      text(f(a, 'mode'), f(b, 'mode')) ||
      text(f(a, 'family'), f(b, 'family')) ||
      key('deal:', a.id) - key('deal:', b.id) ||
      text(a.id, b.id),
  );
  const hands = Array.from({ length: groups }, () => [] as DealCard[]);
  sorted.forEach((card, i) => hands[i % groups].push(card));
  return hands.flatMap((hand, g) =>
    hand.sort((a, b) => key('order:', a.id) - key('order:', b.id) || text(a.id, b.id)).map((card, i) => ({ group: g + 1, position: i + 1, id: card.id })),
  );
}

/** The Review Desk's picking dealer as it was written, as an independent reference. */
function referencePickDeal(ids: string[], seed: string, size: number): Dealt[] {
  if (!ids.length) return [];
  const groups = Math.ceil(ids.length / size);
  const shuffled = [...ids].sort((a, b) => fnv1a(`${seed}:${a}`) - fnv1a(`${seed}:${b}`) || a.localeCompare(b));
  const filled = new Array<number>(groups).fill(0);
  return shuffled.map((id, k) => {
    const g = k % groups;
    filled[g] += 1;
    return { group: g + 1, position: filled[g], id };
  });
}

describe('parity: review desk (board dealer)', () => {
  const deck = cards(4000);
  const opts = { seed: 'seed-1', hash: fnv1a, size: 100, groupCount: 26, balanceBy: ['track', 'mode', 'family'] };
  const dealt = dealGroups(deck, opts);

  it('gives every group exactly one hundred cards, at positions 1 to 100, none twice', () => {
    expect(dealt).toHaveLength(26 * 100);
    expect(new Set(dealt.map((d) => d.id)).size).toBe(dealt.length);
    for (let g = 1; g <= 26; g++) {
      const positions = dealt.filter((d) => d.group === g).map((d) => d.position).sort((a, b) => a - b);
      expect(positions).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    }
  });

  it('is fixed for a seed and different for another', () => {
    expect(dealGroups([...deck].reverse(), opts)).toEqual(dealt);
    expect(dealGroups(deck, { ...opts, seed: 'seed-2' })).not.toEqual(dealt);
  });

  it('gives every group the same mix of track and mode, give or take one', () => {
    const byId = new Map(deck.map((c) => [c.id, c]));
    const counts = new Map<string, number[]>();
    for (const d of dealt) {
      const c = byId.get(d.id)!;
      const kind = `${c.fields!.track}/${c.fields!.mode}`;
      const row = counts.get(kind) ?? new Array<number>(26).fill(0);
      row[d.group - 1] += 1;
      counts.set(kind, row);
    }
    for (const row of counts.values()) expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(1);
  });

  it('refuses when there are not enough cards', () => {
    expect(() => dealGroups(cards(2599), opts)).toThrow(/2600 needed/);
  });

  it('reproduces the old board deal card for card', () => {
    expect(dealt).toEqual(referenceBoardDeal(deck, 'seed-1', 100));
  });
});

describe('parity: review desk (picking dealer)', () => {
  const ids = (n: number) => plainIds(n);

  it('deals every card once into groups of 100 or 99', () => {
    const dealt = dealGroups(ids(9697), { seed: 'seed', hash: fnv1a, size: 100 });
    const sizes = groupSizes(dealt);
    expect(sizes.size).toBe(97);
    expect(Math.max(...sizes.values())).toBe(100);
    expect(Math.min(...sizes.values())).toBe(99);
    expect(new Set(dealt.map((d) => d.id)).size).toBe(9697);
    for (const [group, size] of sizes) {
      const positions = dealt.filter((d) => d.group === group).map((d) => d.position).sort((a, b) => a - b);
      expect(positions).toEqual(Array.from({ length: size }, (_, i) => i + 1));
    }
  });

  it('is the same for the same seed and another for another seed', () => {
    const run = (seed: string) => dealGroups(ids(250), { seed, hash: fnv1a, size: 100 });
    const a = run('one');
    expect(run('one')).toEqual(a);
    expect(run('two')).not.toEqual(a);
    expect(dealGroups([], { seed: 'one', hash: fnv1a, size: 100 })).toEqual([]);
  });

  it('reproduces the old picking deal card for card', () => {
    const list = ids(1234);
    const byId = (a: Dealt, b: Dealt) => (a.id < b.id ? -1 : 1);
    const mine = dealGroups(list, { seed: 'seed', hash: fnv1a, size: 100 }).sort(byId);
    // The old function listed cards in shuffle order; the new one lists them group by group. Each card lands the same.
    expect(mine).toEqual(referencePickDeal(list.map((c) => c.id), 'seed', 100).sort(byId));
  });
});

describe('dealing in general', () => {
  it('works for other group counts and sizes', () => {
    for (const [groupCount, size] of [[1, 5], [3, 7], [10, 12], [4, 1]] as const) {
      const dealt = dealGroups(cards(200), { seed: 's', hash: fnv1a, size, groupCount, balanceBy: ['mode'] });
      expect(dealt).toHaveLength(groupCount * size);
      expect(groupSizes(dealt).size).toBe(groupCount);
      for (const n of groupSizes(dealt).values()) expect(n).toBe(size);
      expect(Math.min(...dealt.map((d) => d.group))).toBe(1);
      expect(Math.max(...dealt.map((d) => d.group))).toBe(groupCount);
    }
  });

  it('numbers groups from 1 and positions from 1', () => {
    const dealt = dealGroups(cards(10), { seed: 's', hash: fnv1a, size: 5, groupCount: 2 });
    expect(Math.min(...dealt.map((d) => d.group))).toBe(1);
    expect(Math.min(...dealt.map((d) => d.position))).toBe(1);
  });

  it('balances over whichever fields it is told to, and only those', () => {
    const deck = Array.from({ length: 120 }, (_, i) => ({ id: `c-${i}`, fields: { colour: i % 2 ? 'red' : 'blue', shape: `s${i % 3}` } }));
    const dealt = dealGroups(deck, { seed: 's', hash: fnv1a, size: 20, groupCount: 6, balanceBy: ['colour'] });
    const byId = new Map(deck.map((c) => [c.id, c]));
    const red = new Array<number>(6).fill(0);
    for (const d of dealt) if (byId.get(d.id)!.fields.colour === 'red') red[d.group - 1] += 1;
    expect(Math.max(...red) - Math.min(...red)).toBeLessThanOrEqual(1);
  });

  it('treats a missing field like an empty one', () => {
    const deck = [{ id: 'a' }, { id: 'b', fields: { k: null } }, { id: 'c', fields: { k: 'x' } }, { id: 'd', fields: { k: 'x' } }];
    expect(() => dealGroups(deck, { seed: 's', hash: fnv1a, size: 2, groupCount: 2, balanceBy: ['k'] })).not.toThrow();
  });

  it('does not depend on the order the cards arrive in, with or without balancing', () => {
    const deck = cards(300);
    for (const balanceBy of [[], ['track', 'mode']]) {
      const o = { seed: 's', hash: fnv1a, size: 10, groupCount: 5, balanceBy };
      expect(dealGroups([...deck].reverse(), o)).toEqual(dealGroups(deck, o));
    }
  });

  it('does not change the cards it is given', () => {
    const deck = cards(50);
    const copy = deck.map((c) => ({ ...c }));
    dealGroups(deck, { seed: 's', hash: fnv1a, size: 5, groupCount: 3, balanceBy: ['mode'] });
    expect(deck).toEqual(copy);
  });

  it('uses the hash it is given', () => {
    const o = { seed: 's', size: 5, groupCount: 3 };
    const a = dealGroups(cards(100), { ...o, hash: fnv1a });
    const b = dealGroups(cards(100), { ...o, hash: (s) => fnv1a(s.split('').reverse().join('')) });
    expect(b).not.toEqual(a);
  });

  it('deals a single short group when there are fewer cards than one group', () => {
    const dealt = dealGroups(plainIds(3), { seed: 's', hash: fnv1a, size: 10 });
    expect(dealt.map((d) => d.group)).toEqual([1, 1, 1]);
    expect(dealt.map((d) => d.position)).toEqual([1, 2, 3]);
  });

  it('refuses a size or a group count that is not a positive whole number', () => {
    const base = { seed: 's', hash: fnv1a };
    expect(() => dealGroups(plainIds(5), { ...base, size: 0 })).toThrow(/size/);
    expect(() => dealGroups(plainIds(5), { ...base, size: 1.5 })).toThrow(/size/);
    expect(() => dealGroups(plainIds(5), { ...base, size: 2, groupCount: 0 })).toThrow(/group count/);
  });

  it('breaks hash ties in code-unit order, or in byte order when asked, as a database dealing the same cards does', () => {
    // An emoji is two UTF-16 units starting below U+FF5E, but its UTF-8 bytes start above it: the two orders disagree.
    const tied = [{ id: '\u{1F600}' }, { id: '\uFF5E', fields: { f: '\uFF5E' } }, { id: 'b', fields: { f: '\u{1F600}' } }];
    const ids = (dealt: Dealt[]) => dealt.map((d) => d.id);
    expect(ids(dealGroups(tied, { seed: 's', hash: () => 0, size: 3 }))).toEqual(['b', '\u{1F600}', '\uFF5E']);
    expect(ids(dealGroups(tied, { seed: 's', hash: () => 0, size: 3, compare: compareBytes }))).toEqual(['b', '\uFF5E', '\u{1F600}']);
    // Field values are ordered the same way: a missing value first, then by the chosen order. One card per group, so
    // the group numbers show the deck's order (inside a group the order hash decides).
    const balanced = (compare?: typeof compareBytes) =>
      ids(dealGroups(tied, { seed: 's', hash: () => 0, size: 1, balanceBy: ['f'], ...(compare ? { compare } : {}) }).sort((x, y) => x.group - y.group));
    expect(balanced()).toEqual(['\u{1F600}', 'b', '\uFF5E']);
    expect(balanced(compareBytes)).toEqual(['\u{1F600}', '\uFF5E', 'b']);
  });
});
