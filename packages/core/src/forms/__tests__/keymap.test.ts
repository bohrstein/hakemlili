import { describe, expect, it } from 'vitest';
import { FREE_LETTERS, RESERVED_LETTERS, boardKey, keyToAction, keymap, letterOf, type KeyContext, type Keymap } from '../keymap';
import { presetForm } from '../presets';
import { checkForm, resolveForm } from '../resolve';
import { FORM_LIMITS, type FormDefinition } from '../schema';

const resolved = (input: unknown): FormDefinition => {
  const result = resolveForm(input, { locale: 'tr' });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.form;
};
const mapOf = (form: FormDefinition): Keymap => {
  const result = keymap(form);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.keymap;
};
const desk: KeyContext = { typing: false, overlay: null, focused: null };
/** A tags form with these options, each `[key, label]` (a bare label is its own key). */
const multi = (options: (string | [string, string])[]) =>
  resolveForm(
    { preset: 'tags', questions: [{ allowCustom: false, options: options.map((o) => (typeof o === 'string' ? { key: o.toLowerCase(), label: o } : { key: o[0], label: o[1] })) }] },
    { locale: 'tr' },
  );

describe('keymap', () => {
  it('gives a choice its digits in option order', () => {
    expect(mapOf(presetForm('binary', { locale: 'tr' })).questions[0]?.bindings).toEqual([
      { option: 'good', keys: ['1'] },
      { option: 'bad', keys: ['2'] },
    ]);
  });

  it('gives a choice between the items of a pair the arrows as well', () => {
    expect(mapOf(presetForm('ab_tie', { locale: 'tr' })).questions[0]?.bindings).toEqual([
      { option: 'a', keys: ['ArrowLeft', '1'] },
      { option: 'b', keys: ['ArrowRight', '2'] },
      { option: 'tie', keys: ['ArrowDown', '3'] },
      { option: 'both_bad', keys: ['ArrowUp', '4'] },
    ]);
  });

  it('gives a scale the digits of its values', () => {
    expect(mapOf(presetForm('ab_graded', { locale: 'tr' })).questions[0]?.bindings.map((b) => b.keys[0])).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('gives each multi label a letter of its own, from the label, never a reserved one', () => {
    const map = mapOf(resolved({ preset: 'tags', questions: [{ allowCustom: true, options: [
      { key: 'hands', label: 'Eller' },
      { key: 'face', label: 'Yüz' },
      { key: 'lips', label: 'Dudak' },
      { key: 'rhythm', label: 'Ritim' },
      { key: 'light', label: 'Işık' },
      { key: 'thin', label: 'İnce' },
    ] }] }));
    // "Ritim": r and i are the desk's, so t; "Işık": ı is never a key, ş stands for s; "İnce": i is reserved, so n.
    expect(map.questions[0]?.bindings).toEqual([
      { option: 'hands', keys: ['e'] },
      { option: 'face', keys: ['y'] },
      { option: 'lips', keys: ['d'] },
      { option: 'rhythm', keys: ['t'] },
      { option: 'light', keys: ['s'] },
      { option: 'thin', keys: ['n'] },
      { keys: ['Enter'] },
    ]);
  });

  it('refuses a form whose label has no free letter, naming the option', () => {
    // R, U and J all belong to the desk.
    expect(multi(['Eller', 'Ruj'])).toEqual({ ok: false, problems: [{ code: 'key_conflict', at: 'questions.0.options.1' }] });
    // Two labels made of the same letter: the second finds it taken.
    expect(multi(['Aa', 'A'])).toEqual({ ok: false, problems: [{ code: 'key_conflict', at: 'questions.0.options.1' }] });
    // The key of the option is the last resort before refusing.
    expect(multi([['lipstick', 'Ruj'], 'Eller']).ok).toBe(true);
  });

  it('lets a multi have as many options as there are free letters, and no more', () => {
    expect(FORM_LIMITS.multiOptions).toBe(FREE_LETTERS);
    const free = [...'abcdefghijklmnopqrstuvwxyz'].filter((letter) => !(letter in RESERVED_LETTERS));
    expect(multi(free.map((letter) => letter.toUpperCase())).ok).toBe(true);
    expect(multi(free.map((letter) => letter.toUpperCase())).ok && free.length).toBe(17);
    expect(checkForm({ ...presetForm('tags', { locale: 'tr' }), questions: [{ key: 'tags', label: 'T', type: 'multi', options: [...free, 'r'].map((l, i) => ({ key: `o${i}`, label: l })) }] }).ok).toBe(false);
  });

  it('gives a text question and a free-tag field Enter', () => {
    const review = resolved({ preset: 'binary', questions: [{}, { type: 'multi' }, { type: 'text' }] });
    expect(mapOf(review).questions.map((q) => q.bindings.at(-1)?.keys)).toEqual([['2'], ['Enter'], ['Enter']]);
  });
});

describe('letterOf', () => {
  it('reads either case and the Turkish layout, and never ı or İ', () => {
    expect(['A', 'a', 'I', 'Z'].map(letterOf)).toEqual(['a', 'a', 'i', 'z']);
    expect(['ı', 'İ', 'ş', 'Ş', '1', 'Enter', ''].map(letterOf)).toEqual([null, null, null, null, null, null, null]);
  });
});

describe('keyToAction', () => {
  const pair = mapOf(presetForm('ab_tie', { locale: 'tr' }));
  const single = mapOf(presetForm('classify', { locale: 'tr' }));

  it('answers a pair with the arrows and with 1 to 4, and moves with J and K', () => {
    expect(keyToAction({ key: 'ArrowLeft' }, desk, pair)).toEqual({ kind: 'answer', question: 'better', option: 'a' });
    expect(keyToAction({ key: 'ArrowRight' }, desk, pair)).toEqual({ kind: 'answer', question: 'better', option: 'b' });
    expect(keyToAction({ key: 'ArrowDown' }, desk, pair)).toEqual({ kind: 'answer', question: 'better', option: 'tie' });
    expect(keyToAction({ key: 'ArrowUp' }, desk, pair)).toEqual({ kind: 'answer', question: 'better', option: 'both_bad' });
    expect(keyToAction({ key: '4' }, desk, pair)).toEqual({ kind: 'answer', question: 'better', option: 'both_bad' });
    expect(keyToAction({ key: '5' }, desk, pair)).toBeNull();
    expect(keyToAction({ key: 'J' }, desk, pair)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'k' }, desk, pair)).toEqual({ kind: 'prevTask' });
    // In a single layout the arrows move between tasks and never answer.
    expect(keyToAction({ key: 'ArrowRight' }, desk, single)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'ArrowDown' }, desk, single)).toBeNull();
  });

  it('answers the focused question with the digits when there are several', () => {
    const rubric = mapOf(presetForm('rubric', { locale: 'tr' }));
    expect(keyToAction({ key: '4' }, desk, rubric)).toEqual({ kind: 'score', question: 'visual', value: 4 });
    expect(keyToAction({ key: '2' }, { ...desk, focused: 'natural' }, rubric)).toEqual({ kind: 'score', question: 'natural', value: 2 });
    expect(keyToAction({ key: '6' }, desk, rubric)).toBeNull();
    expect(keyToAction({ key: '0' }, { ...desk, focused: 'prompt' }, rubric)).toEqual({ kind: 'clear', question: 'prompt' });
    const criteria = mapOf(presetForm('ab_criteria', { locale: 'tr' }));
    expect(keyToAction({ key: 'ArrowRight' }, { ...desk, focused: 'prompt' }, criteria)).toEqual({ kind: 'answer', question: 'prompt', option: 'b' });
    // A criterion without tie has no down arrow.
    expect(keyToAction({ key: 'ArrowUp' }, desk, criteria)).toBeNull();
  });

  it('keeps the global keys of forms.md', () => {
    const keys = { ' ': 'togglePlay', r: 'restart', M: 'mute', z: 'zoom', U: 'undo', '?': 'help', i: 'inputs', g: 'board', X: 'switch', Enter: 'enter', ',': 'frameBack', '.': 'frameForward', '[': 'slower', ']': 'faster' };
    for (const [key, kind] of Object.entries(keys)) expect(keyToAction({ key }, desk, pair), key).toEqual({ kind });
  });

  it('toggles a multi label with its letter in either case, and gives a reserved letter to the desk', () => {
    const map = mapOf(resolved({ preset: 'binary', questions: [{}, { type: 'multi', options: [{ key: 'hands', label: 'Eller' }, { key: 'face', label: 'Yüz' }] }] }));
    expect(keyToAction({ key: 'E' }, desk, map)).toEqual({ kind: 'toggle', question: 'tags', option: 'hands' });
    expect(keyToAction({ key: 'y' }, desk, map)).toEqual({ kind: 'toggle', question: 'tags', option: 'face' });
    expect(keyToAction({ key: 'q' }, desk, map)).toBeNull();
    expect(keyToAction({ key: 'u' }, desk, map)).toEqual({ kind: 'undo' });
  });
});

/**
 * The cases of the old Review Desk's `keys.test.ts` (8), `ugc.test.ts` (`ugcKey`, 3) and `groups.test.ts` (`boardKey`,
 * 3), on the generated keymap of the same forms. Where the new keyboard differs on purpose, the case says so; the
 * differences are listed in docs/engineering/porting.md.
 */
describe('parity: review desk keys', () => {
  const review = mapOf(resolved({ preset: 'binary', questions: [{}, { type: 'multi', key: 'focus_points' }, { type: 'text', key: 'notes' }] }));

  it('moves with the arrows and with J/K in either case', () => {
    expect(keyToAction({ key: 'ArrowRight' }, desk, review)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'ArrowLeft' }, desk, review)).toEqual({ kind: 'prevTask' });
    expect(keyToAction({ key: 'J' }, desk, review)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'k' }, desk, review)).toEqual({ kind: 'prevTask' });
  });

  it('jumps to the next item not judged yet with Shift', () => {
    expect(keyToAction({ key: 'ArrowRight', shiftKey: true }, desk, review)).toEqual({ kind: 'nextOpen' });
    expect(keyToAction({ key: 'J', shiftKey: true }, desk, review)).toEqual({ kind: 'nextOpen' });
  });

  it('judges with 1/2 and clears with 0; U and D no longer judge', () => {
    expect(keyToAction({ key: '1' }, desk, review)).toEqual({ kind: 'answer', question: 'verdict', option: 'good' });
    expect(keyToAction({ key: '2' }, desk, review)).toEqual({ kind: 'answer', question: 'verdict', option: 'bad' });
    expect(keyToAction({ key: '0' }, desk, review)).toEqual({ kind: 'clear', question: 'verdict' });
    // Changed on purpose: a choice answers with digits in every form, and U is undo (forms.md, "Keyboard").
    expect(keyToAction({ key: 'u' }, desk, review)).toEqual({ kind: 'undo' });
    expect(keyToAction({ key: 'd' }, desk, review)).toBeNull();
  });

  it('leaves the browser shortcuts alone', () => {
    expect(keyToAction({ key: 'r', metaKey: true }, desk, review)).toBeNull();
    expect(keyToAction({ key: 'd', ctrlKey: true }, desk, review)).toBeNull();
    // New: Ctrl/Cmd + Enter submits from anywhere, not only from a text field.
    expect(keyToAction({ key: 'Enter', ctrlKey: true }, desk, review)).toEqual({ kind: 'submit' });
  });

  it('ignores letters while typing so they reach the field', () => {
    const typing = { ...desk, typing: true };
    expect(keyToAction({ key: 'u' }, typing, review)).toBeNull();
    expect(keyToAction({ key: 'ArrowRight' }, typing, review)).toBeNull();
  });

  it('leaves the field with Escape and saves and moves on with Cmd/Ctrl+Enter', () => {
    const typing = { ...desk, typing: true };
    expect(keyToAction({ key: 'Escape' }, typing, review)).toEqual({ kind: 'escape' });
    expect(keyToAction({ key: 'Enter', metaKey: true }, typing, review)).toEqual({ kind: 'submit' });
    expect(keyToAction({ key: 'Enter', ctrlKey: true }, typing, review)).toEqual({ kind: 'submit' });
    expect(keyToAction({ key: 'Enter' }, typing, review)).toBeNull();
  });

  it('moves between inputs with the arrows and closes with I', () => {
    const box = { ...desk, overlay: 'inputs' as const };
    expect(keyToAction({ key: 'ArrowRight' }, box, review)).toEqual({ kind: 'inputNext' });
    expect(keyToAction({ key: 'ArrowLeft' }, box, review)).toEqual({ kind: 'inputPrev' });
    expect(keyToAction({ key: 'i' }, box, review)).toEqual({ kind: 'escape' });
    expect(keyToAction({ key: 'u' }, box, review)).toBeNull();
  });

  it('only closes an open overlay with its own key', () => {
    // Changed on purpose: the desk has no filters panel (filters belong to slices); the help is the overlay left.
    const help = { ...desk, overlay: 'help' as const };
    expect(keyToAction({ key: '?' }, help, review)).toEqual({ kind: 'help' });
    expect(keyToAction({ key: 'u' }, help, review)).toBeNull();
    expect(keyToAction({ key: 'g' }, help, review)).toBeNull();
  });
});

describe('parity: review desk ugcKey', () => {
  const picks = mapOf(resolved({ preset: 'classify', questions: [{ options: ['sure', 'maybe', 'no'].map((key) => ({ key, label: key })) }] }));

  it('puts the three decisions under one hand, and 0 takes one back', () => {
    expect(keyToAction({ key: '1' }, desk, picks)).toEqual({ kind: 'answer', question: 'pick', option: 'sure' });
    expect(keyToAction({ key: '2' }, desk, picks)).toEqual({ kind: 'answer', question: 'pick', option: 'maybe' });
    expect(keyToAction({ key: '3' }, desk, picks)).toEqual({ kind: 'answer', question: 'pick', option: 'no' });
    expect(keyToAction({ key: '0' }, desk, picks)).toEqual({ kind: 'clear', question: 'pick' });
  });

  it('moves like the review desk, in either case', () => {
    expect(keyToAction({ key: 'ArrowRight' }, desk, picks)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'ArrowRight', shiftKey: true }, desk, picks)).toEqual({ kind: 'nextOpen' });
    expect(keyToAction({ key: 'J', shiftKey: true }, desk, picks)).toEqual({ kind: 'nextOpen' });
    expect(keyToAction({ key: 'j' }, desk, picks)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'K' }, desk, picks)).toEqual({ kind: 'prevTask' });
    expect(keyToAction({ key: ' ' }, desk, picks)).toEqual({ kind: 'togglePlay' });
    expect(keyToAction({ key: 'g' }, desk, picks)).toEqual({ kind: 'board' });
    expect(keyToAction({ key: '?' }, desk, picks)).toEqual({ kind: 'help' });
    // Changed on purpose: auto-advance is the form's setting (behaviour.autoAdvance), not a key.
    expect(keyToAction({ key: 'A' }, desk, picks)).toBeNull();
  });

  it('stays out of text fields, browser shortcuts, the help and the inputs', () => {
    expect(keyToAction({ key: '1' }, { ...desk, typing: true }, picks)).toBeNull();
    expect(keyToAction({ key: 'Escape' }, { ...desk, typing: true }, picks)).toEqual({ kind: 'escape' });
    expect(keyToAction({ key: '1', metaKey: true }, desk, picks)).toBeNull();
    expect(keyToAction({ key: '1' }, { ...desk, overlay: 'help' }, picks)).toBeNull();
    expect(keyToAction({ key: '?' }, { ...desk, overlay: 'help' }, picks)).toEqual({ kind: 'help' });
    expect(keyToAction({ key: '1' }, { ...desk, overlay: 'inputs' }, picks)).toBeNull();
    expect(keyToAction({ key: 'ArrowRight' }, { ...desk, overlay: 'inputs' }, picks)).toEqual({ kind: 'inputNext' });
    expect(keyToAction({ key: 'i' }, { ...desk, overlay: 'inputs' }, picks)).toEqual({ kind: 'escape' });
  });
});

describe('parity: review desk boardKey', () => {
  const board = { typing: false, groups: 26 };

  it('opens a group with its letter, in either case', () => {
    expect(boardKey({ key: 'c' }, board)).toEqual({ kind: 'open', group: 3 });
    expect(boardKey({ key: 'Z' }, board)).toEqual({ kind: 'open', group: 26 });
    expect(boardKey({ key: 'i' }, board)).toEqual({ kind: 'open', group: 9 });
    // New: a letter past the last group opens nothing.
    expect(boardKey({ key: 'z' }, { ...board, groups: 4 })).toBeNull();
  });

  it('moves and opens with the arrows and Enter', () => {
    expect(boardKey({ key: 'ArrowDown' }, board)).toEqual({ kind: 'move', delta: 1 });
    expect(boardKey({ key: 'ArrowUp' }, board)).toEqual({ kind: 'move', delta: -1 });
    expect(boardKey({ key: 'Enter' }, board)).toEqual({ kind: 'enter' });
  });

  it('ignores other keys, browser shortcuts and typing', () => {
    expect(boardKey({ key: 'ı' }, board)).toBeNull();
    expect(boardKey({ key: 'ş' }, board)).toBeNull();
    expect(boardKey({ key: '1' }, board)).toBeNull();
    expect(boardKey({ key: 'r', metaKey: true }, board)).toBeNull();
    expect(boardKey({ key: 'a' }, { ...board, typing: true })).toBeNull();
  });
});

describe('a slider\'s keys', () => {
  const slider = presetForm('slider', { locale: 'tr' });
  const map = mapOf(slider);

  it('are the horizontal arrows, by 1 and with Shift by 10, and Enter to go on', () => {
    expect(map.questions[0]).toEqual({ question: 'score', type: 'slider', bindings: [{ keys: ['ArrowLeft', 'ArrowRight'] }, { keys: ['Enter'] }] });
    expect(keyToAction({ key: 'ArrowRight' }, desk, map)).toEqual({ kind: 'nudge', question: 'score', delta: 1 });
    expect(keyToAction({ key: 'ArrowLeft' }, desk, map)).toEqual({ kind: 'nudge', question: 'score', delta: -1 });
    expect(keyToAction({ key: 'ArrowRight', shiftKey: true }, desk, map)).toEqual({ kind: 'nudge', question: 'score', delta: 10 });
    expect(keyToAction({ key: 'ArrowLeft', shiftKey: true }, desk, map)).toEqual({ kind: 'nudge', question: 'score', delta: -10 });
    expect(keyToAction({ key: 'Enter' }, desk, map)).toEqual({ kind: 'enter' });
  });

  it('leave the tasks to J and K while the slider is focused, and no digit answers it', () => {
    expect(keyToAction({ key: 'j' }, desk, map)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'k' }, desk, map)).toEqual({ kind: 'prevTask' });
    expect(keyToAction({ key: '5' }, desk, map)).toBeNull();
    expect(keyToAction({ key: '0' }, desk, map)).toEqual({ kind: 'clear', question: 'score' });
    expect(keyToAction({ key: 'ArrowUp' }, desk, map)).toBeNull();
  });

  it('are the arrows of the tasks again once another question is focused', () => {
    const withComment = mapOf(resolved({ preset: 'slider', questions: [{}, { type: 'text', key: 'note', label: 'Not' }] }));
    expect(keyToAction({ key: 'ArrowRight' }, { ...desk, focused: 'note' }, withComment)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'ArrowRight' }, { ...desk, focused: 'score' }, withComment)).toEqual({ kind: 'nudge', question: 'score', delta: 1 });
    expect(keyToAction({ key: 'ArrowRight' }, { ...desk, typing: true, focused: 'score' }, withComment)).toBeNull();
  });
});

describe('a set\'s keys', () => {
  const map = mapOf(presetForm('best_of_n', { locale: 'tr', size: 5 }));

  it('pick the item at a place with its digit, and leave the arrows to the tasks', () => {
    expect(map.questions[0]?.bindings).toEqual([
      { option: 'a', keys: ['1'] },
      { option: 'b', keys: ['2'] },
      { option: 'c', keys: ['3'] },
      { option: 'd', keys: ['4'] },
      { option: 'e', keys: ['5'] },
    ]);
    expect(keyToAction({ key: '3' }, desk, map)).toEqual({ kind: 'answer', question: 'best', option: 'c' });
    expect(keyToAction({ key: '6' }, desk, map)).toBeNull();
    expect(keyToAction({ key: 'ArrowRight' }, desk, map)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'ArrowLeft' }, desk, map)).toEqual({ kind: 'prevTask' });
    expect(keyToAction({ key: 'ArrowDown' }, desk, map)).toBeNull();
  });
});

describe('a ranking\'s and a best-worst\'s keys', () => {
  it('are the places\' digits, as many as the set shows, each naming the item there', () => {
    for (const [key, question] of [['ranking', 'order'], ['best_worst', 'ends']] as const) {
      const map = mapOf(presetForm(key, { locale: 'tr', size: 3 }));
      expect(map.questions[0]).toEqual({ question, type: key === 'ranking' ? 'rank' : 'best_worst', bindings: [{ option: 'a', keys: ['1'] }, { option: 'b', keys: ['2'] }, { option: 'c', keys: ['3'] }] });
      expect(keyToAction({ key: '2' }, desk, map)).toEqual({ kind: 'pick', question, option: 'b' });
      expect(keyToAction({ key: '4' }, desk, map)).toBeNull();
      expect(keyToAction({ key: '0' }, desk, map)).toEqual({ kind: 'clear', question });
      // The arrows stay the tasks', as in every set.
      expect(keyToAction({ key: 'ArrowRight' }, desk, map)).toEqual({ kind: 'nextTask' });
    }
  });
});

describe('a score per item\'s keys', () => {
  const map = mapOf(presetForm('multi_ref', { locale: 'tr', size: 3 }));

  it('are a digit per place to go to an item, the arrows for its score, and Enter to go on', () => {
    expect(map.questions[0]).toEqual({
      question: 'scores',
      type: 'multi_slider',
      bindings: [{ option: 'a', keys: ['1'] }, { option: 'b', keys: ['2'] }, { option: 'c', keys: ['3'] }, { keys: ['ArrowLeft', 'ArrowRight'] }, { keys: ['Enter'] }],
    });
    expect(keyToAction({ key: '2' }, desk, map)).toEqual({ kind: 'item', question: 'scores', option: 'b' });
    expect(keyToAction({ key: '4' }, desk, map)).toBeNull();
    expect(keyToAction({ key: 'ArrowRight' }, desk, map)).toEqual({ kind: 'nudge', question: 'scores', delta: 1 });
    expect(keyToAction({ key: 'ArrowLeft', shiftKey: true }, desk, map)).toEqual({ kind: 'nudge', question: 'scores', delta: -10 });
    expect(keyToAction({ key: 'Enter' }, desk, map)).toEqual({ kind: 'enter' });
    // The tasks are J and K's while the scores take the arrows.
    expect(keyToAction({ key: 'j' }, desk, map)).toEqual({ kind: 'nextTask' });
  });
});

describe('keyToAction with a before/after handle focused', () => {
  const handle: KeyContext = { typing: false, overlay: null, focused: null, handle: true };
  const pairForm = keymap({ layout: 'pair', size: 2, questions: [{ key: 'better', type: 'choice', label: 'Better', required: true, options: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] }] } as never);
  const pairMap = pairForm.ok ? pairForm.keymap : (undefined as never);
  const singleForm = keymap({ layout: 'single', questions: [{ key: 'q', type: 'choice', label: 'Q', required: true, options: [{ key: 'good', label: 'Good' }, { key: 'bad', label: 'Bad' }] }] } as never);
  const singleMap = singleForm.ok ? singleForm.keymap : (undefined as never);

  it('leaves the horizontal arrows to the handle: they answer nothing and move no task', () => {
    for (const shiftKey of [false, true]) {
      expect(keyToAction({ key: 'ArrowLeft', shiftKey }, handle, pairMap)).toBeNull();
      expect(keyToAction({ key: 'ArrowRight', shiftKey }, handle, pairMap)).toBeNull();
      expect(keyToAction({ key: 'ArrowRight', shiftKey }, handle, singleMap)).toBeNull();
    }
    // Without the handle they answer, as before.
    expect(keyToAction({ key: 'ArrowLeft' }, { ...handle, handle: false }, pairMap)).toEqual({ kind: 'answer', question: 'better', option: 'a' });
    expect(keyToAction({ key: 'ArrowLeft' }, { typing: false, overlay: null, focused: null }, pairMap)).toEqual({ kind: 'answer', question: 'better', option: 'a' });
  });

  it('keeps every other key working', () => {
    expect(keyToAction({ key: '1' }, handle, pairMap)).toEqual({ kind: 'answer', question: 'better', option: 'a' });
    expect(keyToAction({ key: 'j' }, handle, pairMap)).toEqual({ kind: 'nextTask' });
    expect(keyToAction({ key: 'u' }, handle, pairMap)).toEqual({ kind: 'undo' });
    expect(keyToAction({ key: ' ' }, handle, pairMap)).toEqual({ kind: 'togglePlay' });
    expect(keyToAction({ key: 'Escape' }, handle, pairMap)).toEqual({ kind: 'escape' });
  });
});

describe('keyToAction with a ranking\'s named target focused (the same handle flag, P2-16)', () => {
  const ranking = keymap(presetForm('ranking', { locale: 'tr' }));
  const map = ranking.ok ? ranking.keymap : (undefined as never);
  const desk: KeyContext = { typing: false, overlay: null, focused: 'order' };

  it('leaves ← and → to the target: they move no task, answer nothing and name nothing', () => {
    expect(keyToAction({ key: 'ArrowRight' }, desk, map)).toEqual({ kind: 'nextTask' });
    for (const key of ['ArrowLeft', 'ArrowRight']) expect(keyToAction({ key }, { ...desk, handle: true }, map)).toBeNull();
  });

  it('keeps the digits, 0 and Enter working while a target is focused', () => {
    expect(keyToAction({ key: '2' }, { ...desk, handle: true }, map)).toEqual({ kind: 'pick', question: 'order', option: 'b' });
    expect(keyToAction({ key: '0' }, { ...desk, handle: true }, map)).toEqual({ kind: 'clear', question: 'order' });
    expect(keyToAction({ key: 'Enter' }, { ...desk, handle: true }, map)).toEqual({ kind: 'enter' });
  });
});

