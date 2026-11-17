/**
 * Deterministic dealing of cards into numbered groups. One function covers both Review Desk dealers:
 *
 * - with `groupCount`: a seeded sample of exactly `groupCount x size` cards (the old A-Z board of 26 x 100);
 * - without it: every card, into `ceil(n / size)` groups (the old picking groups).
 *
 * Same cards, same seed, same hash: same deal, whatever order the cards arrive in.
 */

export interface DealCard {
  id: string;
  /** The values `balanceBy` reads. A missing or null value sorts first, as an empty string. */
  fields?: Record<string, string | null | undefined>;
}

export interface DealOptions {
  seed: string;
  /** Injected string hash, for example `fnv1a`. */
  hash: (s: string) => number;
  /** Cards per group. */
  size: number;
  /** Exact number of groups: then exactly `groupCount x size` cards are sampled. Omit to deal every card. */
  groupCount?: number;
  /** Field keys the deck is ordered by before dealing, so every group gets the same mix. Empty: a plain shuffle. */
  balanceBy?: readonly string[];
  /**
   * How ids and field values are ordered when hashes tie. Code-unit order by default, as the old dealers did; a deal a
   * database must reproduce passes `compareBytes` (UTF-8 bytes, `COLLATE "C"`).
   */
  compare?: (a: string, b: string) => number;
}

export interface Dealt {
  /** 1-based. */
  group: number;
  /** 1-based, inside the group. */
  position: number;
  id: string;
}

/** Code-unit order: the same in every runtime and locale. */
const codeUnits = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

export function dealGroups(cards: readonly DealCard[], options: DealOptions): Dealt[] {
  const { seed, hash, size, groupCount, balanceBy = [], compare = codeUnits } = options;
  const text = (a: string | null | undefined, b: string | null | undefined): number => compare(a ?? '', b ?? '');
  if (!Number.isInteger(size) || size < 1) throw new Error(`group size must be a positive integer, got ${size}`);
  if (groupCount !== undefined && (!Number.isInteger(groupCount) || groupCount < 1)) {
    throw new Error(`group count must be a positive integer, got ${groupCount}`);
  }
  const wanted = groupCount === undefined ? cards.length : groupCount * size;
  if (cards.length < wanted) throw new Error(`only ${cards.length} cards, ${wanted} needed`);
  if (cards.length === 0) return [];
  const groups = groupCount ?? Math.ceil(cards.length / size);

  const key = (salt: string, id: string) => hash(`${seed}:${salt}${id}`);
  const sample = [...cards].sort((a, b) => key('', a.id) - key('', b.id) || text(a.id, b.id)).slice(0, wanted);
  const balanced = balanceBy.length > 0;
  const deck = balanced
    ? sample.sort((a, b) => {
        for (const field of balanceBy) {
          const order = text(a.fields?.[field], b.fields?.[field]);
          if (order) return order;
        }
        return key('deal:', a.id) - key('deal:', b.id) || text(a.id, b.id);
      })
    : sample;

  const hands = Array.from({ length: groups }, () => [] as DealCard[]);
  deck.forEach((card, i) => hands[i % groups].push(card));
  return hands.flatMap((hand, g) =>
    (balanced ? hand.sort((a, b) => key('order:', a.id) - key('order:', b.id) || text(a.id, b.id)) : hand).map((card, i) => ({
      group: g + 1,
      position: i + 1,
      id: card.id,
    })),
  );
}
