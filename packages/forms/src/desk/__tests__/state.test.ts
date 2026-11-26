import { describe, expect, it } from 'vitest';
import { presetForm, resolveForm, type FormDefinition } from '@hakemli/core';
import { canonical, cardsChoose, chosenLabel, criteriaOptions, criteriaRows, deskStep, initialDesk, isLocked, itemOf, itemTarget, takesPlace, leavesOnEscape, placeOf, resumeDesk, secondsLeft, typedScore, type DeskContext, type DeskEffect, type DeskEvent, type DeskState } from '../state';

const resolved = (input: unknown): FormDefinition => {
  const result = resolveForm(input, { locale: 'tr' });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.form;
};

/** Runs events through the desk, collecting the effects. */
function run(form: FormDefinition, events: DeskEvent[], { tasks = 3, flipped = false, now = 1000, start, order }: { tasks?: number; flipped?: boolean; now?: number; start?: DeskState; order?: string } = {}) {
  let state = start ?? initialDesk(form, 0);
  const effects: DeskEffect[] = [];
  for (const event of events) {
    const context: DeskContext = { form, tasks, now, flipped, ...(order ? { order } : {}) };
    const step = deskStep(state, event, context);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}

const submits = (effects: DeskEffect[]) => effects.filter((e) => e.kind === 'submit').map((e) => (e.kind === 'submit' ? [e.index, e.answers] : null));

describe('one question, one key', () => {
  it('submits on the answer and opens the next task', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    const { state, effects } = run(form, [{ kind: 'answer', question: 'better', option: 'tie' }]);
    expect(submits(effects)).toEqual([[0, { better: 'tie' }]]);
    expect(state.index).toBe(1);
    expect(state.focused).toBe('better');
  });

  it('does the same with a scale', () => {
    const { effects } = run(presetForm('rating', { locale: 'tr' }), [{ kind: 'score', question: 'quality', value: 4 }]);
    expect(submits(effects)).toEqual([[0, { quality: 4 }]]);
  });

  it('waits for Enter when the form does not advance by itself', () => {
    const form = { ...presetForm('binary', { locale: 'tr' }), behaviour: { minViewMs: 0, autoAdvance: false, allowSkip: false } };
    const answered = run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }]);
    expect(submits(answered.effects)).toEqual([]);
    expect(submits(run(form, [{ kind: 'enter' }], { start: answered.state }).effects)).toEqual([[0, { verdict: 'good' }]]);
  });

  it('ends after the last task, and an answer there does nothing more', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const { state, effects } = run(form, [
      { kind: 'answer', question: 'verdict', option: 'good' },
      { kind: 'answer', question: 'verdict', option: 'bad' },
      { kind: 'answer', question: 'verdict', option: 'good' },
    ], { tasks: 2 });
    expect(state.done).toBe(true);
    expect(submits(effects)).toHaveLength(2);
  });
});

describe('a graded pair is stored about the items', () => {
  const form = presetForm('ab_graded', { locale: 'tr' });
  const stored = (flipped: boolean, value: number, over: { order?: string } = {}) => submits(run(form, [{ kind: 'score', question: 'preference', value }], { flipped, ...over }).effects);

  it('stores the pressed value as it is when the pair is shown as drawn', () => {
    expect(stored(false, 2)).toEqual([[0, { preference: 2 }]]);
    expect(stored(false, 2, { order: 'ab' })).toEqual([[0, { preference: 2 }]]);
  });

  it('mirrors it when the pair is flipped (1 means "the left item much better", the left item is b)', () => {
    expect(stored(true, 2)).toEqual([[0, { preference: 6 }]]);
    expect(stored(true, 1)).toEqual([[0, { preference: 7 }]]);
    expect(stored(true, 4)).toEqual([[0, { preference: 4 }]]);
    expect(stored(false, 2, { order: 'ba' })).toEqual([[0, { preference: 6 }]]);
  });

  it('leaves a scale on a single item alone', () => {
    const rating = presetForm('rating', { locale: 'tr' });
    expect(submits(run(rating, [{ kind: 'score', question: 'quality', value: 2 }], { flipped: true }).effects)).toEqual([[0, { quality: 2 }]]);
  });
});

describe('focus moves by itself', () => {
  const rubric = presetForm('rubric', { locale: 'tr' });

  it('moves to the next question after each answer, and the last answer submits', () => {
    const first = run(rubric, [{ kind: 'score', question: 'visual', value: 4 }]);
    expect(first.state.focused).toBe('prompt');
    const second = run(rubric, [{ kind: 'score', question: 'prompt', value: 3 }], { start: first.state });
    expect(second.state.focused).toBe('natural');
    const last = run(rubric, [{ kind: 'score', question: 'natural', value: 5 }], { start: second.state });
    expect(submits(last.effects)).toEqual([[0, { visual: 4, prompt: 3, natural: 5 }]]);
  });

  it('goes back to what is missing instead of submitting', () => {
    const { state, effects } = run(rubric, [
      { kind: 'score', question: 'visual', value: 4 },
      { kind: 'focus', question: 'natural' },
      { kind: 'score', question: 'natural', value: 2 },
    ]);
    expect(submits(effects)).toEqual([]);
    expect(state.focused).toBe('prompt');
    expect(state.problems).toEqual([]);
  });

  it('runs the old Review Desk form: verdict, tags typed with Enter, a note, Ctrl+Enter', () => {
    const review = resolved({ preset: 'binary', questions: [{}, { type: 'multi', key: 'focus_points' }, { type: 'text', key: 'notes' }] });
    const { state, effects } = run(review, [
      { kind: 'answer', question: 'verdict', option: 'bad' },
      { kind: 'enter' },
      { kind: 'addTag', question: 'focus_points', tag: '  Eller  Kayıyor ' },
      { kind: 'type', question: null },
      { kind: 'enter' },
    ]);
    expect(state.focused).toBe('focus_points');
    expect(state.typing).toBe('focus_points');
    // The tag is tidied as it is added, not only when the response is sent.
    expect(state.answers[0]?.focus_points).toEqual(['eller kayıyor']);
    expect(run(review, [{ kind: 'addTag', question: 'focus_points', tag: 'ELLER kayıyor' }], { start: state }).state.answers[0]?.focus_points).toEqual(['eller kayıyor']);
    // Enter in the tag field with nothing typed is the field's own business; leaving it, focus the note and type.
    const noted = run(review, [{ kind: 'type', question: null }, { kind: 'focus', question: 'notes' }, { kind: 'enter' }, { kind: 'text', question: 'notes', value: 'El eriyor.' }, { kind: 'submit' }], { start: state });
    expect(submits([...effects, ...noted.effects])).toEqual([[0, { verdict: 'bad', focus_points: ['eller kayıyor'], notes: 'El eriyor.' }]]);
  });

  it('moves on from the tags to the note when the tag field is left with an empty Enter', () => {
    const review = resolved({ preset: 'binary', questions: [{}, { type: 'multi', key: 'focus_points' }, { type: 'text', key: 'notes' }] });
    const { state, effects } = run(review, [
      { kind: 'answer', question: 'verdict', option: 'good' },
      { kind: 'enter' },
      { kind: 'addTag', question: 'focus_points', tag: 'renk' },
      { kind: 'done', question: 'focus_points' },
    ]);
    expect(state.focused).toBe('notes');
    expect(state.typing).toBeNull();
    const rest = run(review, [
      { kind: 'enter' },
      { kind: 'text', question: 'notes', value: 'Güzel.' },
      { kind: 'submit' },
    ], { start: state });
    expect(submits([...effects, ...rest.effects])).toEqual([[0, { verdict: 'good', focus_points: ['renk'], notes: 'Güzel.' }]]);
    expect(rest.state.index).toBe(1);
  });

  it('submits a verdict alone with Ctrl+Enter when the rest is optional: two keys, as keysPerTask says', () => {
    const review = resolved({ preset: 'binary', questions: [{}, { type: 'multi' }, { type: 'text' }] });
    const { effects } = run(review, [{ kind: 'answer', question: 'verdict', option: 'good' }, { kind: 'submit' }]);
    expect(submits(effects)).toEqual([[0, { verdict: 'good' }]]);
  });

  it('refuses a submit with a required answer missing, and points at it', () => {
    const { state, effects } = run(rubric, [{ kind: 'score', question: 'visual', value: 4 }, { kind: 'submit' }]);
    expect(submits(effects)).toEqual([]);
    expect(state.problems.map((p) => p.question)).toEqual(['prompt', 'natural']);
    expect(state.focused).toBe('prompt');
  });
});

describe('undo', () => {
  it('takes back the last submitted answer and returns to that task with it', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    const { state, effects } = run(form, [{ kind: 'answer', question: 'better', option: 'a' }, { kind: 'answer', question: 'better', option: 'b' }, { kind: 'undo' }]);
    expect(effects.at(-1)).toEqual({ kind: 'undo', index: 1 });
    expect(state.index).toBe(1);
    expect(state.answers[1]).toEqual({ better: 'b' });
    expect(state.submitted).toEqual([0]);
  });

  it('goes back further with each undo, and does nothing when nothing is left', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const { state, effects } = run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }, { kind: 'undo' }, { kind: 'undo' }]);
    expect(effects.filter((e) => e.kind === 'undo')).toEqual([{ kind: 'undo', index: 0 }]);
    expect(state.index).toBe(0);
  });

  it('reopens the desk after the last task', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const { state } = run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }, { kind: 'undo' }], { tasks: 1 });
    expect(state.done).toBe(false);
  });

  it('keeps a task once in the undo list when it is answered again after going back to it', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const { state } = run(form, [
      { kind: 'answer', question: 'verdict', option: 'good' },
      { kind: 'answer', question: 'verdict', option: 'good' },
      { kind: 'go', index: 0 },
      { kind: 'answer', question: 'verdict', option: 'bad' },
    ]);
    expect(state.submitted).toEqual([1, 0]);
  });

  it('lets a changed answer be submitted again, once', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const { state, effects } = run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }, { kind: 'undo' }, { kind: 'answer', question: 'verdict', option: 'bad' }]);
    expect(submits(effects)).toEqual([[0, { verdict: 'good' }], [0, { verdict: 'bad' }]]);
    expect(state.submitted).toEqual([0]);
  });
});

describe('minimum view time', () => {
  const form = { ...presetForm('binary', { locale: 'tr' }), behaviour: { minViewMs: 3000, autoAdvance: true, allowSkip: false } };

  it('keeps answers locked until the time has passed on a new task', () => {
    const early = run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }], { now: 1000 });
    expect(early.effects).toEqual([{ kind: 'locked' }]);
    expect(submits(run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }], { now: 3000 }).effects)).toHaveLength(1);
  });

  it('never locks a form without a view time, whatever the clock says', () => {
    const free = presetForm('binary', { locale: 'tr' });
    const state = initialDesk(free, 5000);
    expect(isLocked(state, { form: free, now: 1000 })).toBe(false);
  });

  it('does not lock a task seen before', () => {
    const start = initialDesk(form, 0);
    const back = run(form, [{ kind: 'nextTask' }, { kind: 'prevTask' }], { now: 100, start });
    expect(isLocked(back.state, { form, now: 100 })).toBe(false);
  });
});

describe('a pair shown the other way round', () => {
  it('stores the answer against the item, not the side', () => {
    expect(canonical('a', true)).toBe('b');
    expect(canonical('tie', true)).toBe('tie');
    const { effects } = run(presetForm('ab_tie', { locale: 'tr' }), [{ kind: 'answer', question: 'better', option: 'a' }], { flipped: true });
    expect(submits(effects)).toEqual([[0, { better: 'b' }]]);
  });
});

describe('moving between tasks', () => {
  it('skips to the next task not answered yet, and keeps every task\'s answers', () => {
    const form = presetForm('binary', { locale: 'tr' });
    const { state } = run(form, [{ kind: 'answer', question: 'verdict', option: 'good' }, { kind: 'prevTask' }, { kind: 'nextOpen' }], { tasks: 3 });
    expect(state.index).toBe(1);
    expect(state.answers[0]).toEqual({ verdict: 'good' });
  });

  it('opens and closes the help, and Escape leaves a field', () => {
    const form = presetForm('comment', { locale: 'tr' });
    const typing = run(form, [{ kind: 'enter' }]).state;
    expect(typing.typing).toBe('comment');
    expect(run(form, [{ kind: 'escape' }], { start: typing }).state.typing).toBeNull();
    const help = run(form, [{ kind: 'help' }]).state;
    expect(help.help).toBe(true);
    expect(run(form, [{ kind: 'escape' }], { start: help }).state.help).toBe(false);
  });
});

describe('leaving on Escape', () => {
  it('leaves only when the desk has nothing of its own to close', () => {
    const state = initialDesk(presetForm('ab_tie', { locale: 'tr' }), 0);
    expect(leavesOnEscape(state, false)).toBe(true);
    expect(leavesOnEscape({ ...state, help: true }, false)).toBe(false);
    expect(leavesOnEscape({ ...state, typing: 'comment' }, false)).toBe(false);
    expect(leavesOnEscape(state, true)).toBe(false);
  });
});

describe('a queue taken up again', () => {
  const form = presetForm('ab_tie', { locale: 'tr' });

  it('opens the first task without an answer and shows the answers already given', () => {
    const state = resumeDesk(form, 0, 4, { answers: { 0: { better: 'a' }, 2: { better: 'tie' } }, submitted: [0, 2] });
    expect(state.index).toBe(1);
    expect(state.answers).toEqual({ 0: { better: 'a' }, 2: { better: 'tie' } });
    expect(state.done).toBe(false);
  });

  it('takes back only the reviewer\'s own answers, the last first', () => {
    // Task 1 holds someone else's live decision: shown, but not the reviewer's to take back.
    const start = resumeDesk(form, 0, 3, { answers: { 0: { better: 'a' }, 1: { better: 'b' } }, submitted: [0] });
    const { state, effects } = run(form, [{ kind: 'undo' }, { kind: 'undo' }], { tasks: 3, start });
    expect(effects).toEqual([{ kind: 'undo', index: 0 }]);
    expect(state.index).toBe(0);
  });

  it('is done when every task was answered, and leaves out what it cannot point at', () => {
    const state = resumeDesk(form, 0, 2, { answers: { 0: { better: 'a' }, 1: { better: 'b' } }, submitted: [0, 1, 5] });
    expect(state.done).toBe(true);
    expect(state.submitted).toEqual([0, 1]);
    expect(resumeDesk(form, 0, 0, { answers: {}, submitted: [] }).done).toBe(false);
  });
});

describe('a slider', () => {
  const form = presetForm('slider', { locale: 'tr' });
  const nudge = (delta: number): DeskEvent => ({ kind: 'nudge', question: 'score', delta });
  const scoreOf = (state: DeskState) => state.answers[state.index]?.score;

  it('is placed at its middle by the first key, then moves, and never leaves its ends', () => {
    expect(scoreOf(run(form, [nudge(1)]).state)).toBe(50);
    expect(scoreOf(run(form, [nudge(-10)]).state)).toBe(50);
    expect(scoreOf(run(form, [nudge(1), nudge(1), nudge(10)]).state)).toBe(61);
    expect(scoreOf(run(form, [nudge(1), ...Array.from({ length: 7 }, () => nudge(10))]).state)).toBe(100);
    expect(scoreOf(run(form, [nudge(1), ...Array.from({ length: 7 }, () => nudge(-10))]).state)).toBe(0);
  });

  it('does not submit by itself: Enter sends it, and 0 is an answer', () => {
    const moved = run(form, [nudge(1), nudge(10)]);
    expect(moved.effects).toEqual([]);
    expect(moved.state.index).toBe(0);
    const sent = run(form, [nudge(1), nudge(10), { kind: 'enter' }]);
    expect(submits(sent.effects)).toEqual([[0, { score: 60 }]]);
    expect(sent.state.index).toBe(1);
    const zero = run(form, [{ kind: 'score', question: 'score', value: 0 }, { kind: 'enter' }]);
    expect(submits(zero.effects)).toEqual([[0, { score: 0 }]]);
  });

  it('takes the pointer\'s place to the nearest whole number inside its ends, without moving on', () => {
    const at = (value: number) => run(form, [{ kind: 'score', question: 'score', value }]);
    expect(scoreOf(at(72).state)).toBe(72);
    expect(scoreOf(at(72.6).state)).toBe(73);
    expect(scoreOf(at(140).state)).toBe(100);
    expect(scoreOf(at(-3).state)).toBe(0);
    expect(scoreOf(at(Number.NaN).state)).toBeUndefined();
    expect(at(72).effects).toEqual([]);
  });

  it('is cleared by 0\'s key, asked for when Enter comes too early, and locked like any answer', () => {
    expect(scoreOf(run(form, [nudge(1), { kind: 'clear', question: 'score' }]).state)).toBeUndefined();
    const early = run(form, [{ kind: 'enter' }]);
    expect(early.effects).toEqual([]);
    expect(early.state.index).toBe(0);
    const refused = run(form, [{ kind: 'submit' }]);
    expect(refused.state.problems).toEqual([{ question: 'score', code: 'required' }]);
    const slow = { ...form, behaviour: { ...form.behaviour, minViewMs: 5000 } };
    const locked = run(slow, [nudge(1)], { now: 1000 });
    expect(locked.effects).toEqual([{ kind: 'locked' }]);
    expect(scoreOf(locked.state)).toBeUndefined();
  });

  it('is only a slider\'s: a nudge on another question does nothing', () => {
    const rating = presetForm('rating', { locale: 'tr' });
    expect(run(rating, [{ kind: 'nudge', question: 'quality', delta: 1 }]).state.answers).toEqual({});
  });
});

describe('a set shown in an order of its own', () => {
  const form = presetForm('best_of_n', { locale: 'tr' });

  it('takes the option at a place as the item shown there', () => {
    // Shown as c, a, d, b: the second place holds item a, the fourth item b.
    expect(submits(run(form, [{ kind: 'answer', question: 'best', option: 'b' }], { order: 'cadb' }).effects)).toEqual([[0, { best: 'a' }]]);
    expect(submits(run(form, [{ kind: 'answer', question: 'best', option: 'd' }], { order: 'cadb' }).effects)).toEqual([[0, { best: 'b' }]]);
    expect(submits(run(form, [{ kind: 'answer', question: 'best', option: 'a' }], { order: 'abcd' }).effects)).toEqual([[0, { best: 'a' }]]);
  });

  it('maps a place to its item and back, and leaves every other option as it is', () => {
    for (const order of ['cadb', 'abcd', 'dcba', 'ba', 'hgfedcba']) {
      for (const slot of order) expect(placeOf(itemOf(slot, order), order), `${order} ${slot}`).toBe(slot);
    }
    expect(itemOf('c', 'cadb')).toBe('d');
    expect(placeOf('d', 'cadb')).toBe('c');
    expect(itemOf('tie', 'ba')).toBe('tie');
    expect(itemOf('sharp', 'cadb')).toBe('sharp');
    expect(placeOf('sharp', 'cadb')).toBe('sharp');
    // A place the set does not have, and a single item, mean themselves.
    expect(itemOf('e', 'cadb')).toBe('e');
    expect(itemOf('a', 'a')).toBe('a');
    expect(placeOf('c', 'ab')).toBe('c');
  });
});

describe('a ranking', () => {
  const form = presetForm('ranking', { locale: 'tr' });
  const pick = (option: string): DeskEvent => ({ kind: 'pick', question: 'order', option });
  const enterEvent: DeskEvent = { kind: 'enter' };

  it('names the items in the order pressed, the last one by itself, and waits for Enter to send (D-049)', () => {
    // Shown as c, a, d, b: place 2 holds item a, place 1 item c, place 4 item b; item d is whoever is left.
    const named = run(form, [pick('b'), pick('a'), pick('d')], { order: 'cadb' });
    expect(named.effects).toEqual([]);
    expect(named.state.index).toBe(0);
    expect(named.state.focused).toBe('order');
    expect(named.state.answers[0]).toEqual({ order: ['a', 'c', 'b', 'd'] });
    const { state, effects } = run(form, [{ kind: 'enter' }], { order: 'cadb', start: named.state });
    expect(submits(effects)).toEqual([[0, { order: ['a', 'c', 'b', 'd'] }]]);
    expect(state.index).toBe(1);
  });

  it('is not an answer until every item has its place', () => {
    const two = run(form, [pick('b'), pick('a')], { order: 'cadb' });
    expect(two.effects).toEqual([]);
    expect(two.state.answers[0]).toEqual({ order: ['a', 'c'] });
    // Sent too early it is refused, and the focus stays on it.
    const early = run(form, [pick('b'), { kind: 'submit' }], { order: 'cadb' });
    expect(submits(early.effects)).toEqual([]);
    expect(early.state.problems).toEqual([{ question: 'order', code: 'too_few' }]);
    expect(early.state.index).toBe(0);
    // Enter on a required ranking half named is not a submit: nothing is sent, but it is asked for and the focus stays.
    const entered = run(form, [pick('b'), { kind: 'enter' }], { order: 'cadb' });
    expect(entered.effects).toEqual([]);
    expect(entered.state.problems).toEqual([{ question: 'order', code: 'too_few' }]);
    expect(entered.state.focused).toBe('order');
    expect(entered.state.index).toBe(0);
    // Naming one more clears the alert, as any answer does.
    expect(run(form, [pick('a')], { order: 'cadb', start: entered.state }).state.problems).toEqual([]);
    // Ctrl+Enter asks for it the same way.
    expect(run(form, [pick('b'), { kind: 'submit' }], { order: 'cadb' }).state.problems).toEqual(entered.state.problems);
    // Enter on a ranking that is whole but for a later required question goes on to it, not to a refusal.
    const withNote = resolved({ preset: 'ranking', size: 3, questions: [{}, { type: 'text', key: 'note', label: 'Not', required: true }] });
    const whole = run(withNote, [{ kind: 'pick', question: 'order', option: 'a' }, { kind: 'pick', question: 'order', option: 'b' }], { order: 'abc' });
    expect(whole.state.focused).toBe('order');
    const onward = run(withNote, [enterEvent], { order: 'abc', start: whole.state });
    expect(onward.effects).toEqual([]);
    expect(onward.state.focused).toBe('note');
  });

  it('can be reordered among the named items, never sends, and keeps the focus', () => {
    const named = run(form, [pick('a'), pick('b'), pick('c')], { order: 'abcd' });
    expect(named.state.answers[0]).toEqual({ order: ['a', 'b', 'c', 'd'] });
    const move = (from: number, to: number): DeskEvent => ({ kind: 'move', question: 'order', from, to });
    const after = (event: DeskEvent) => run(form, [event], { order: 'abcd', start: named.state });
    expect(after(move(3, 0)).state.answers[0]).toEqual({ order: ['d', 'a', 'b', 'c'] });
    expect(after(move(0, 2)).state.answers[0]).toEqual({ order: ['b', 'c', 'a', 'd'] });
    expect(after(move(1, 2)).state.answers[0]).toEqual({ order: ['a', 'c', 'b', 'd'] });
    expect(after(move(1, 2)).effects).toEqual([]);
    expect(after(move(1, 2)).state.index).toBe(0);
    expect(after(move(1, 2)).state.focused).toBe('order');
    // Nothing happens for the same place, a place outside the answer, or a question that is not a ranking.
    for (const event of [move(1, 1), move(-1, 0), move(0, 4), move(0.5, 1), move(Number.NaN, 0), { kind: 'move', question: 'nope', from: 0, to: 1 } as DeskEvent]) {
      expect(after(event).state.answers[0]).toEqual({ order: ['a', 'b', 'c', 'd'] });
    }
  });

  it('can be reordered while only part of it is named, within what is named', () => {
    const two = run(form, [pick('a'), pick('b')], { order: 'abcd' });
    const moved = run(form, [{ kind: 'move', question: 'order', from: 1, to: 0 }], { order: 'abcd', start: two.state });
    expect(moved.state.answers[0]).toEqual({ order: ['b', 'a'] });
    expect(run(form, [{ kind: 'move', question: 'order', from: 1, to: 2 }], { order: 'abcd', start: two.state }).state.answers[0]).toEqual({ order: ['a', 'b'] });
    // Nothing named, nothing to move; a best-worst has no reordering.
    expect(run(form, [{ kind: 'move', question: 'order', from: 0, to: 1 }]).state.answers[0]).toBeUndefined();
    const ends = presetForm('best_worst', { locale: 'tr' });
    const both = run(ends, [{ kind: 'pick', question: 'ends', option: 'a' }, { kind: 'pick', question: 'ends', option: 'b' }], { order: 'abcd' });
    expect(run(ends, [{ kind: 'move', question: 'ends', from: 0, to: 1 }], { order: 'abcd', start: both.state }).state.answers[0]).toEqual({ ends: ['a', 'b'] });
  });

  it('holds a reordering to the view lock, and the stored answer follows it', () => {
    const slow = { ...form, behaviour: { ...form.behaviour, minViewMs: 5000 } };
    const start = { ...initialDesk(slow, 0), answers: { 0: { order: ['a', 'b'] } } };
    const step = run(slow, [{ kind: 'move', question: 'order', from: 0, to: 1 }], { order: 'abcd', now: 100, start });
    expect(step.effects).toEqual([{ kind: 'locked' }]);
    expect(step.state.answers[0]).toEqual({ order: ['a', 'b'] });
  });

  it('with Enter after a reordering sends the order as it now stands', () => {
    const named = run(form, [pick('a'), pick('b'), pick('c')], { order: 'abcd' });
    const { effects } = run(form, [{ kind: 'move', question: 'order', from: 3, to: 0 }, enterEvent], { order: 'abcd', start: named.state });
    expect(submits(effects)).toEqual([[0, { order: ['d', 'a', 'b', 'c'] }]]);
  });

  it('ignores a number already used and a place the set does not have, and starts over with 0', () => {
    const again = run(form, [pick('b'), pick('b'), pick('e')], { order: 'cadb' });
    expect(again.state.answers[0]).toEqual({ order: ['a'] });
    const cleared = run(form, [pick('b'), pick('a'), { kind: 'clear', question: 'order' }, pick('c')], { order: 'cadb' });
    expect(cleared.state.answers[0]).toEqual({ order: ['d'] });
    expect(cleared.effects).toEqual([]);
  });

  it('of three takes two keys and Enter, with or without the form going on by itself', () => {
    const three = presetForm('ranking', { locale: 'tr', size: 3 });
    expect(submits(run(three, [pick('c'), pick('a')], { order: 'abc' }).effects)).toEqual([]);
    expect(submits(run(three, [pick('c'), pick('a'), enterEvent], { order: 'abc' }).effects)).toEqual([[0, { order: ['c', 'a', 'b'] }]]);
    const manual = { ...three, behaviour: { ...three.behaviour, autoAdvance: false } };
    const waiting = run(manual, [pick('c'), pick('a')], { order: 'abc' });
    expect(waiting.effects).toEqual([]);
    expect(submits(run(manual, [pick('c'), pick('a'), enterEvent], { order: 'abc' }).effects)).toEqual([[0, { order: ['c', 'a', 'b'] }]]);
    // Whole, it takes nothing more.
    expect(run(manual, [pick('c'), pick('a'), pick('b')], { order: 'abc' }).state.answers[0]).toEqual({ order: ['c', 'a', 'b'] });
  });

  it('is locked like any answer, and is only a ranking\'s: a pick on a choice does nothing', () => {
    const slow = { ...form, behaviour: { ...form.behaviour, minViewMs: 5000 } };
    expect(run(slow, [pick('a')], { order: 'abcd', now: 100 }).effects).toEqual([{ kind: 'locked' }]);
    const choice = presetForm('best_of_n', { locale: 'tr' });
    expect(run(choice, [{ kind: 'pick', question: 'best', option: 'a' }], { order: 'abcd' }).state.answers).toEqual({});
  });
});

describe('a best-worst', () => {
  const form = presetForm('best_worst', { locale: 'tr' });
  const pick = (option: string): DeskEvent => ({ kind: 'pick', question: 'ends', option });

  it('takes the first number as the best and the second as the worst, and sends on Enter (D-049)', () => {
    // Shown as c, a, d, b: place 3 holds item d, place 1 item c.
    expect(submits(run(form, [pick('c'), pick('a')], { order: 'cadb' }).effects)).toEqual([]);
    expect(run(form, [pick('c'), pick('a')], { order: 'cadb' }).state.answers[0]).toEqual({ ends: ['d', 'c'] });
    expect(submits(run(form, [pick('c'), pick('a'), { kind: 'enter' }], { order: 'cadb' }).effects)).toEqual([[0, { ends: ['d', 'c'] }]]);
  });

  it('waits for the worst, never takes the best twice, and starts over with 0', () => {
    const one = run(form, [pick('c')], { order: 'cadb' });
    expect(one.effects).toEqual([]);
    expect(one.state.answers[0]).toEqual({ ends: ['d'] });
    expect(run(form, [pick('c'), pick('c')], { order: 'cadb' }).effects).toEqual([]);
    expect(submits(run(form, [pick('c'), { kind: 'clear', question: 'ends' }, pick('b'), pick('d'), { kind: 'enter' }], { order: 'cadb' }).effects)).toEqual([[0, { ends: ['a', 'b'] }]]);
  });

  it('takes no third item once both ends are named', () => {
    const manual = { ...form, behaviour: { ...form.behaviour, autoAdvance: false } };
    const { state, effects } = run(manual, [pick('a'), pick('b'), pick('c')], { order: 'abcd' });
    expect(state.answers[0]).toEqual({ ends: ['a', 'b'] });
    expect(effects).toEqual([]);
  });

  it('asks for the ends on Enter while one is missing, and stays there (also with a comment after it)', () => {
    for (const events of [[], [pick('c')]]) {
      const { state, effects } = run(form, [...events, { kind: 'enter' }], { order: 'cadb' });
      expect(effects).toEqual([]);
      expect(state.problems.map((p) => p.question)).toEqual(['ends']);
      expect(state.focused).toBe('ends');
    }
    const withNote = resolved({ preset: 'best_worst', questions: [{}, { type: 'text', key: 'note', label: 'Not' }] });
    const half = run(withNote, [pick('a'), { kind: 'enter' }], { order: 'abcd' });
    expect(half.state.focused).toBe('ends');
    expect(half.state.problems.map((p) => p.question)).toEqual(['ends']);
  });

  it('with a comment after it stays on the ends once both are named, and Enter moves on to the comment', () => {
    const withNote = resolved({ preset: 'best_worst', questions: [{}, { type: 'text', key: 'note', label: 'Not' }] });
    const { state, effects } = run(withNote, [pick('a'), pick('b')], { order: 'abcd' });
    expect(effects).toEqual([]);
    expect(state.focused).toBe('ends');
    expect(run(withNote, [{ kind: 'enter' }], { order: 'abcd', start: state }).state.focused).toBe('note');
    expect(run(withNote, [pick('a')], { order: 'abcd' }).state.focused).toBe('ends');
  });
});

describe('a score per item', () => {
  const form = presetForm('multi_ref', { locale: 'tr', size: 3 });
  const nudge = (delta: number): DeskEvent => ({ kind: 'nudge', question: 'scores', delta });
  const item = (option: string): DeskEvent => ({ kind: 'item', question: 'scores', option });
  const enter: DeskEvent = { kind: 'enter' };

  it('scores the item at a place, the first press at the middle, each against the item shown there', () => {
    // Shown as c, a, b: the first place holds item c, the third item b.
    const { state } = run(form, [nudge(1), nudge(10), item('c'), nudge(-1), nudge(-1)], { order: 'cab' });
    expect(state.answers[0]).toEqual({ scores: { c: 60, b: 49 } });
    expect(state.item).toBe('c');
  });

  it('goes to the next item with Enter, and sends once every item has its score', () => {
    const { state, effects } = run(form, [nudge(1), enter, nudge(10), enter, nudge(-10), enter], { order: 'cab' });
    expect(submits(effects)).toEqual([[0, { scores: { c: 50, a: 50, b: 50 } }]]);
    expect(state.index).toBe(1);
    // The next task starts from its first item.
    expect(state.item).toBe('a');
  });

  it('goes with Enter to the next place in order, even one already scored', () => {
    const { state } = run(form, [item('b'), nudge(1), item('a'), enter], { order: 'abc' });
    expect(state.item).toBe('b');
  });

  it('is not whole until every item has its score: a later question does not send it half done', () => {
    const withTags = resolved({ preset: 'multi_ref', size: 3, questions: [{}, { type: 'multi', key: 'tags', label: 'Etiket', options: [], allowCustom: true }] });
    const { state, effects } = run(withTags, [nudge(1), { kind: 'done', question: 'tags' }], { order: 'abc' });
    expect(effects).toEqual([]);
    expect(state.problems).toEqual([]);
    expect(state.focused).toBe('scores');
  });

  it('from the last item goes back to the first one without a score, and sends nothing until all have one', () => {
    const { state, effects } = run(form, [item('c'), nudge(1), enter], { order: 'abc' });
    expect(effects).toEqual([]);
    expect(state.item).toBe('a');
    const early = run(form, [nudge(1), { kind: 'submit' }], { order: 'abc' });
    expect(early.state.problems).toEqual([{ question: 'scores', code: 'too_few' }]);
  });

  it('takes the pointer\'s place to the nearest whole number inside 0 to 100, on the item it was put on', () => {
    const { state, effects } = run(form, [{ kind: 'scoreItem', question: 'scores', option: 'b', value: 72.6 }, { kind: 'scoreItem', question: 'scores', option: 'c', value: 140 }], { order: 'cab' });
    expect(state.answers[0]).toEqual({ scores: { a: 73, b: 100 } });
    expect(state.item).toBe('c');
    expect(effects).toEqual([]);
    expect(run(form, [{ kind: 'scoreItem', question: 'scores', option: 'd', value: 5 }], { order: 'cab' }).state.answers).toEqual({});
  });

  it('keeps every score inside its ends, is cleared by 0\'s key, and is locked like any answer', () => {
    expect(run(form, [nudge(1), nudge(60), nudge(-200)], { order: 'abc' }).state.answers[0]).toEqual({ scores: { a: 0 } });
    expect(run(form, [nudge(1), nudge(100)], { order: 'abc' }).state.answers[0]).toEqual({ scores: { a: 100 } });
    expect(run(form, [nudge(1), { kind: 'clear', question: 'scores' }], { order: 'abc' }).state.answers[0]).toEqual({});
    const slow = { ...form, behaviour: { ...form.behaviour, minViewMs: 5000 } };
    expect(run(slow, [nudge(1)], { order: 'abc', now: 100 }).effects).toEqual([{ kind: 'locked' }]);
    expect(run(slow, [{ kind: 'scoreItem', question: 'scores', option: 'a', value: 40 }], { order: 'abc', now: 100 }).effects).toEqual([{ kind: 'locked' }]);
    // Going to an item is not an answer: it is never locked.
    expect(run(slow, [item('b')], { order: 'abc', now: 100 }).state.item).toBe('b');
  });

  it('is only a score per item\'s: a place the set does not have, or another question, does nothing', () => {
    expect(run(form, [item('d')], { order: 'abc' }).state.item).toBe('a');
    const slider = presetForm('slider', { locale: 'tr' });
    expect(run(slider, [{ kind: 'item', question: 'score', option: 'b' }]).state.item).toBe('a');
    expect(run(slider, [{ kind: 'scoreItem', question: 'score', option: 'a', value: 5 }]).state.answers).toEqual({});
  });
});

describe('the view lock seconds and the confirmation', () => {
  it('counts the seconds left, rounded up, and none once the lock is over', () => {
    const base = presetForm('ab_tie', { locale: 'tr' });
    const form: FormDefinition = { ...base, behaviour: { ...base.behaviour, minViewMs: 3000 } };
    const state = initialDesk(form, 0);
    expect(secondsLeft(state, { form, now: 0 })).toBe(3);
    expect(secondsLeft(state, { form, now: 2100 })).toBe(1);
    expect(secondsLeft(state, { form, now: 3000 })).toBe(0);
    expect(secondsLeft(state, { form, now: 9000 })).toBe(0);
  });

  it('names the option chosen as it stood where it was shown, never the item behind it', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    expect(chosenLabel(form, { better: 'a' }, 'ab')).toBe('A');
    // Shown the other way round, item a stood on the right: the reviewer pressed B.
    expect(chosenLabel(form, { better: 'a' }, 'ba')).toBe('B');
    expect(chosenLabel(form, { better: 'tie' }, 'ba')).not.toMatch(/^[AB]$/);
    expect(chosenLabel(presetForm('rating', { locale: 'tr' }), { quality: 4 }, 'ab')).toBeUndefined();
  });
});

describe('a click on an item', () => {
  const click = (place: string): DeskEvent => ({ kind: 'clickItem', place });

  it('answers a pair as its key does, against the item shown at the place', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    expect(submits(run(form, [click('a')]).effects)).toEqual([[0, { better: 'a' }]]);
    // Shown the other way round: the left place holds item b.
    expect(submits(run(form, [click('a')], { flipped: true }).effects)).toEqual([[0, { better: 'b' }]]);
    expect(submits(run(form, [click('b')], { flipped: true, order: 'ba' }).effects)).toEqual([[0, { better: 'a' }]]);
    expect(run(form, [click('a')]).state.index).toBe(1);
  });

  it('answers a shuffled set against the item shown at the place', () => {
    const form = presetForm('best_of_n', { locale: 'tr' });
    expect(submits(run(form, [click('b')], { order: 'cadb' }).effects)).toEqual([[0, { best: 'a' }]]);
    expect(submits(run(form, [click('d')], { order: 'cadb' }).effects)).toEqual([[0, { best: 'b' }]]);
  });

  it('is held back by the view lock, as a key is', () => {
    const form = { ...presetForm('ab_tie', { locale: 'tr' }), behaviour: { minViewMs: 3000, autoAdvance: true, allowSkip: false } };
    const early = run(form, [click('a')], { now: 1000 });
    expect(early.effects).toEqual([{ kind: 'locked' }]);
    expect(early.state.answers[0]).toBeUndefined();
    expect(submits(run(form, [click('a')], { now: 3000 }).effects)).toHaveLength(1);
  });

  it('can be taken back with undo', () => {
    const form = presetForm('ab_tie', { locale: 'tr' });
    const sent = run(form, [click('a')]);
    const back = run(form, [{ kind: 'undo' }], { start: sent.state });
    expect(back.effects).toEqual([{ kind: 'undo', index: 0 }]);
    expect(back.state.answers[0]).toEqual({ better: 'a' });
  });

  it('names the item next in a ranking, as its digit does', () => {
    const form = presetForm('ranking', { locale: 'tr' });
    const { state, effects } = run(form, [click('c')], { order: 'cadb' });
    expect(state.answers[0]).toEqual({ order: ['d'] });
    expect(effects).toEqual([]);
    // Clicking a named item again does nothing.
    expect(run(form, [click('c'), click('c')], { order: 'cadb' }).state.answers[0]).toEqual({ order: ['d'] });
  });

  it('names the best and then the worst in a best-worst, and sends on Enter', () => {
    const form = presetForm('best_worst', { locale: 'tr' });
    expect(submits(run(form, [click('c'), click('a')], { order: 'cadb' }).effects)).toEqual([]);
    expect(submits(run(form, [click('c'), click('a'), { kind: 'enter' }], { order: 'cadb' }).effects)).toEqual([[0, { ends: ['d', 'c'] }]]);
  });

  it('moves to that item in a score per item, scoring nothing', () => {
    const form = presetForm('multi_ref', { locale: 'tr', size: 3 });
    const { state, effects } = run(form, [click('c')], { order: 'cab' });
    expect(state.item).toBe('c');
    expect(state.answers[0]).toBeUndefined();
    expect(effects).toEqual([]);
    // The arrows then score the item at that place.
    expect(run(form, [{ kind: 'nudge', question: 'scores', delta: 1 }], { start: state, order: 'cab' }).state.answers[0]).toEqual({ scores: { b: 50 } });
  });

  it('does nothing when no question is about the items, or the place is not one', () => {
    for (const form of [presetForm('binary', { locale: 'tr' }), presetForm('rating', { locale: 'tr' })]) {
      const { state, effects } = run(form, [click('a')]);
      expect(effects).toEqual([]);
      expect(state.answers[0]).toBeUndefined();
    }
    const pair = presetForm('ab_tie', { locale: 'tr' });
    for (const place of ['c', 'tie', 'z', '']) expect(run(pair, [click(place)]).effects, place).toEqual([]);
    expect(run(presetForm('ranking', { locale: 'tr' }), [click('h')]).state.answers[0]).toBeUndefined();
  });

  describe('which question it answers', () => {
    // Two questions about the items that are not choices (a choice between items twice is `ab_criteria`: rows, no clicks).
    const pair = presetForm('ab_tie', { locale: 'tr' });
    const ranked = presetForm('ranking', { locale: 'tr' });
    const first = ranked.questions[0] as (typeof ranked.questions)[number];
    const form = { ...ranked, questions: [first, { ...first, key: 'second' }] } as FormDefinition;
    const withNote = { ...ranked, questions: [{ type: 'text', key: 'note', label: 'Not', required: false, multiline: false, maxLength: 200 }, first] } as unknown as FormDefinition;

    it('is the focused one when it is about the items', () => {
      const focused = { ...initialDesk(form, 0), focused: 'second' };
      expect(itemTarget(form, 'second')?.key).toBe('second');
      expect(run(form, [click('b')], { start: focused }).state.answers[0]).toEqual({ second: ['b'] });
    });

    it('is the first one that is, when the focus is on something else', () => {
      expect(itemTarget(withNote, 'note')?.key).toBe(first.key);
      const typing = { ...initialDesk(withNote, 0), focused: 'note' };
      expect(run(withNote, [click('a')], { start: typing }).state.answers[0]).toEqual({ [first.key]: ['a'] });
      expect(itemTarget(form, 'nowhere')?.key).toBe(first.key);
    });

    it('knows which places a question takes', () => {
      const choice = pair.questions[0] as (typeof pair.questions)[number];
      expect(takesPlace(pair, choice, 'a')).toBe(true);
      expect(takesPlace(pair, choice, 'tie')).toBe(false);
      expect(takesPlace(pair, choice, 'c')).toBe(false);
    });
  });
});

describe('a slider you type into', () => {
  const form = presetForm('slider', { locale: 'tr' });
  const score = (value: number): DeskEvent => ({ kind: 'score', question: 'score', value });
  const nudge = (delta: number): DeskEvent => ({ kind: 'nudge', question: 'score', delta });
  const scoreOf = (state: DeskState) => state.answers[state.index]?.score;

  it('reads whole numbers only; empty, letters and decimals leave the answer alone', () => {
    expect(typedScore('72')).toBe(72);
    expect(typedScore(' 072 ')).toBe(72);
    for (const bad of ['', ' ', 'a', '7a', '7.5', '-3', '1e2', '12345678901']) expect(typedScore(bad)).toBeUndefined();
  });

  it('clamps a typed value to the ends, and does not advance or send', () => {
    expect(scoreOf(run(form, [score(250)]).state)).toBe(100);
    expect(scoreOf(run(form, [score(0)]).state)).toBe(0);
    const typed = run(form, [score(72)]);
    expect(typed.effects).toEqual([]);
    expect(typed.state.index).toBe(0);
    // A value typed after the first keeps the answer; nothing typed (not a number) never reaches deskStep.
    expect(scoreOf(run(form, [score(72), score(Number.NaN)]).state)).toBe(72);
  });

  it('steps by 1 and, with Shift, by 10 from the typed value; the first press on an untouched slider places it', () => {
    expect(scoreOf(run(form, [score(40), nudge(1)]).state)).toBe(41);
    expect(scoreOf(run(form, [score(40), nudge(-10)]).state)).toBe(30);
    expect(scoreOf(run(form, [nudge(1)]).state)).toBe(50);
    expect(scoreOf(run(form, [nudge(1), nudge(-1)]).state)).toBe(49);
    expect(scoreOf(run(form, [score(95), nudge(10)]).state)).toBe(100);
  });

  it('goes on with Enter as on the slider: sends on the last question, and not an empty one', () => {
    const sent = run(form, [{ kind: 'focus', question: 'score' }, score(72), { kind: 'enter' }]);
    expect(submits(sent.effects)).toEqual([[0, { score: 72 }]]);
    expect(sent.state.index).toBe(1);
    // Required and still empty: nothing is sent.
    expect(submits(run(form, [{ kind: 'focus', question: 'score' }, { kind: 'enter' }]).effects)).toEqual([]);
  });

  it('aims a typed value and a step at the row, in a score per item', () => {
    const multi = presetForm('multi_ref', { locale: 'tr', size: 3 });
    const key = multi.questions[0]!.key;
    const after = run(multi, [
      { kind: 'item', question: key, option: 'b' },
      { kind: 'scoreItem', question: key, option: 'b', value: 30 },
      { kind: 'item', question: key, option: 'c' },
      { kind: 'nudge', question: key, delta: 10 },
      { kind: 'item', question: key, option: 'b' },
      { kind: 'nudge', question: key, delta: -1 },
    ]);
    expect(after.state.answers[0]?.[key]).toEqual({ c: 50, b: 29 });
  });
});


describe('several questions that choose between the items (ab_criteria)', () => {
  const criteria = presetForm('ab_criteria', { locale: 'tr' });

  it('has the cards choose only when exactly one question does', () => {
    for (const key of ['ab', 'ab_tie', 'ref_closer', 'real_or_generated'] as const) {
      const form = presetForm(key, { locale: 'tr', layout: 'pair' });
      expect(cardsChoose(form), key).toBe(true);
      expect(criteriaRows(form), key).toBe(false);
    }
    expect(cardsChoose(presetForm('best_of_n', { locale: 'tr' }))).toBe(true);
    expect(cardsChoose(criteria)).toBe(false);
    expect(criteriaRows(criteria)).toBe(true);
    // A single item has no cards to choose, and a ranking is not a choice.
    expect(criteriaRows(presetForm('binary', { locale: 'tr' }))).toBe(false);
    expect(cardsChoose(presetForm('ranking', { locale: 'tr' }))).toBe(false);
  });

  it('makes a click on a card answer nothing, and no card the target of a question', () => {
    expect(itemTarget(criteria, 'visual')).toBeUndefined();
    expect(run(criteria, [{ kind: 'clickItem', place: 'a' }]).state.answers[0]).toBeUndefined();
    // With one choice it stays as it was.
    expect(itemTarget(presetForm('ab_tie', { locale: 'tr' }), 'better')?.key).toBe('better');
  });

  it('orders a criterion\'s row A, the tie, B, then both bad', () => {
    const keys = (list: { key: string }[]) => criteriaOptions(list).map((o) => o.key);
    expect(keys(criteria.questions.flatMap((q) => (q.type === 'choice' ? [q.options] : []))[0] ?? [])).toEqual(['a', 'tie', 'b']);
    expect(keys([{ key: 'a' }, { key: 'b' }, { key: 'tie' }, { key: 'both_bad' }])).toEqual(['a', 'tie', 'b', 'both_bad']);
    expect(keys([{ key: 'a' }, { key: 'b' }])).toEqual(['a', 'b']);
    // A set's numbered options keep their order.
    expect(keys([{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('answers each criterion in its own row, against the item shown at the place', () => {
    const answer = (question: string, option: string): DeskEvent => ({ kind: 'answer', question, option });
    const shown = run(criteria, [answer('visual', 'a'), answer('prompt', 'tie'), answer('natural', 'b')]);
    expect(submits(shown.effects)).toEqual([[0, { visual: 'a', prompt: 'tie', natural: 'b' }]]);
    // Flipped: the left place (A) holds item b, and the right (B) item a; a tie stays a tie.
    const flipped = run(criteria, [answer('visual', 'a'), answer('prompt', 'tie'), answer('natural', 'b')], { flipped: true });
    expect(submits(flipped.effects)).toEqual([[0, { visual: 'b', prompt: 'tie', natural: 'a' }]]);
    const ordered = run(criteria, [answer('visual', 'b'), answer('prompt', 'b'), answer('natural', 'a')], { order: 'ba' });
    expect(submits(ordered.effects)).toEqual([[0, { visual: 'a', prompt: 'a', natural: 'b' }]]);
  });
});
