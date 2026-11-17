/**
 * The difference between two texts, word by word, for a text pair on the desk (docs/product/content-model.md,
 * "Rendering by modality": two columns with the differences highlighted). Whitespace is kept with the word before it,
 * so joining the pieces of one side gives back that side exactly.
 */

export type DiffPiece = { kind: 'same' | 'only'; text: string };
export type WordDiff = { a: DiffPiece[]; b: DiffPiece[]; compared: boolean };

/** Above this many words on a side the texts are shown without highlight: the table below grows with the product. */
export const DIFF_MAX_WORDS = 4_000;

/** Words with the whitespace that follows each; leading whitespace is a piece of its own. */
export function words(text: string): string[] {
  return text.match(/^\s+|\S+\s*/g) ?? [];
}

const core = (word: string) => word.trimEnd();

function pieces(tokens: string[], keep: boolean[]): DiffPiece[] {
  const out: DiffPiece[] = [];
  tokens.forEach((token, index) => {
    const kind = keep[index] ? 'same' : 'only';
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += token;
    else out.push({ kind, text: token });
  });
  return out;
}

/** Marks the words of each side that the other side does not have, by the longest common run of words. */
export function wordDiff(a: string, b: string): WordDiff {
  const left = words(a);
  const right = words(b);
  if (left.length > DIFF_MAX_WORDS || right.length > DIFF_MAX_WORDS) {
    return { a: a ? [{ kind: 'same', text: a }] : [], b: b ? [{ kind: 'same', text: b }] : [], compared: false };
  }
  // lengths[i][j]: the longest common run of left[i..] and right[j..], compared without trailing whitespace.
  const rows = left.length + 1;
  const cols = right.length + 1;
  const lengths = new Uint32Array(rows * cols);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      lengths[i * cols + j] =
        core(left[i] as string) === core(right[j] as string)
          ? (lengths[(i + 1) * cols + j + 1] as number) + 1
          : Math.max(lengths[(i + 1) * cols + j] as number, lengths[i * cols + j + 1] as number);
    }
  }
  const keepLeft = new Array<boolean>(left.length).fill(false);
  const keepRight = new Array<boolean>(right.length).fill(false);
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (core(left[i] as string) === core(right[j] as string)) {
      keepLeft[i] = true;
      keepRight[j] = true;
      i += 1;
      j += 1;
    } else if ((lengths[(i + 1) * cols + j] as number) >= (lengths[i * cols + j + 1] as number)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return { a: pieces(left, keepLeft), b: pieces(right, keepRight), compared: true };
}
