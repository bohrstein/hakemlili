import { describe, expect, it } from 'vitest';
import { presetForm } from '../../forms/presets';
import { boardCells, CELL } from '../board';

describe('boardCells', () => {
  it('draws an undecided position as a dot and a decided one by the tone of its first answer', () => {
    const binary = presetForm('binary', { locale: 'tr' });
    expect(boardCells(binary, [null, 'good', 'bad', true, undefined])).toBe(`.${CELL.good}${CELL.bad}${CELL.decided}.`);
  });

  it('marks a tie as in between and both bad as bad, and the items themselves without a tone', () => {
    const ab = presetForm('ab_tie', { locale: 'tr' });
    expect(boardCells(ab, ['a', 'b', 'tie', 'both_bad'])).toBe(`${CELL.decided}${CELL.decided}${CELL.neutral}${CELL.bad}`);
  });

  it('reads a single item\'s scale by thirds, and a pair\'s scale as decided only', () => {
    const five = presetForm('rating', { locale: 'tr' });
    expect(boardCells(five, [1, 2, 3, 4, 5])).toBe('--=++');
    const seven = { ...five, questions: [{ ...five.questions[0], max: 7 } as (typeof five.questions)[number]] };
    expect(boardCells(seven, [1, 2, 3, 4, 5, 6, 7])).toBe('---=+++');
    const graded = presetForm('ab_graded', { locale: 'tr' });
    expect(boardCells(graded, [1, 7])).toBe(`${CELL.decided}${CELL.decided}`);
  });

  it('reads a slider by thirds too: up to 33 bad, from 67 good', () => {
    expect(boardCells(presetForm('slider', { locale: 'tr' }), [0, 33, 34, 50, 66, 67, 100])).toBe('--===++');
  });

  it('marks any other answer as decided', () => {
    const comment = presetForm('comment', { locale: 'tr' });
    expect(boardCells(comment, ['iyi', null])).toBe(`${CELL.decided}.`);
  });
});
