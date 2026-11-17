import { describe, expect, it } from 'vitest';
import {
  ago,
  continueTarget,
  countCells,
  firstOpen,
  groupState,
  isGroupNumber,
  myOpenGroup,
  nextGroupAfter,
  nextUndecided,
  progressState,
  totalCells,
  type ClaimableGroup,
  type ProgressGroup,
} from '../groups';

const ME = 'me@example.com';
const OTHER = 'other@example.com';

function claimable(number: number, cells: string, extra: Partial<ClaimableGroup> = {}): ClaimableGroup {
  return { number, cells, claimedBy: null, claimedAt: null, ...extra };
}

function progress(number: number, mine: string, extra: Partial<ProgressGroup> = {}): ProgressGroup {
  return { number, mine, myLastAt: null, reviewers: [], ...extra };
}

describe('parity: review desk (board cells)', () => {
  it('counts decisions', () => {
    expect(countCells('.+-~+')).toMatchObject({ decided: 4, byCell: { '+': 2, '-': 1, '~': 1 } });
  });

  it('finds the next one not decided, wrapping round', () => {
    expect(firstOpen('++.+.', 0)).toBe(2);
    expect(firstOpen('++.+.', 3)).toBe(4);
    expect(firstOpen('.+++', 2)).toBe(0);
    expect(firstOpen('+-+')).toBe(-1);
  });

  it('goes back to the unfinished group touched last', () => {
    const groups = [
      progress(1, '++..', { myLastAt: '2026-11-01T10:00:00Z' }),
      progress(2, '+...', { myLastAt: '2026-11-02T10:00:00Z' }),
      progress(3, '....'),
    ];
    expect(continueTarget(groups, ME)).toEqual({ group: 2, kind: 'continue' });
  });

  it('starts the first group nobody is in, skipping ones a colleague has started', () => {
    const groups = [
      progress(1, '++++'),
      progress(2, '....', { reviewers: [{ id: OTHER, decided: 3 }] }),
      progress(3, '....'),
    ];
    expect(continueTarget(groups, ME)).toEqual({ group: 3, kind: 'start' });
  });

  it('falls back to a group a colleague is in, and to nothing once all are done', () => {
    const taken = { reviewers: [{ id: OTHER, decided: 1 }] };
    expect(continueTarget([progress(1, '++++'), progress(2, '....', taken)], ME)).toEqual({ group: 2, kind: 'start' });
    expect(continueTarget([progress(1, '++++'), progress(2, '-+-+')], ME)).toBeNull();
  });

  it('suggests the next free group along, wrapping round, and nothing when all are done', () => {
    const taken = { reviewers: [{ id: OTHER, decided: 1 }] };
    const groups = [progress(1, '....'), progress(2, '++++'), progress(3, '....', taken), progress(4, '....')];
    expect(nextGroupAfter(groups, 2, ME)).toBe(4);
    expect(nextGroupAfter(groups, 4, ME)).toBe(1);
    expect(nextGroupAfter([progress(1, '++'), progress(2, '--')], 1, ME)).toBeNull();
  });
});

describe('parity: review desk (picking groups)', () => {
  it('counts one group', () => {
    expect(countCells('ssm.x..')).toMatchObject({ decided: 4, byCell: { s: 2, m: 1, x: 1 } });
  });

  it('adds up the team across groups', () => {
    const totals = totalCells([{ cells: 'ssx' }, { cells: 'm..' }, { cells: 'smx' }]);
    expect(totals).toMatchObject({ byCell: { s: 3, m: 2, x: 2 }, decided: 7, total: 9, groups: 3, finished: 2 });
  });

  it('tells free, mine, someone else’s and done apart', () => {
    expect(groupState(claimable(1, '..'), ME)).toBe('free');
    expect(groupState(claimable(1, 's.', { claimedBy: ME }), ME)).toBe('mine');
    expect(groupState(claimable(1, 's.', { claimedBy: OTHER }), ME)).toBe('taken');
    expect(groupState(claimable(1, 'sx', { claimedBy: ME }), ME)).toBe('done');
  });

  it('carries on with the group taken first that is not finished', () => {
    const groups = [
      claimable(4, 'ss', { claimedBy: ME, claimedAt: '2026-11-13T08:00:00Z' }),
      claimable(7, 's.', { claimedBy: ME, claimedAt: '2026-11-13T10:00:00Z' }),
      claimable(2, '..', { claimedBy: ME, claimedAt: '2026-11-13T09:00:00Z' }),
      claimable(1, '..', { claimedBy: OTHER, claimedAt: '2026-11-13T07:00:00Z' }),
    ];
    expect(myOpenGroup(groups, ME)).toBe(2);
    expect(myOpenGroup([claimable(1, '..')], ME)).toBeNull();
  });

  it('finds the next card not decided, wrapping round', () => {
    expect(nextUndecided('s.s.', 1)).toBe(3);
    expect(nextUndecided('s.s.', 3)).toBe(1);
    expect(nextUndecided('ssmx', 0)).toBe(-1);
  });

  it('says how long ago', () => {
    const now = Date.parse('2026-11-13T12:00:00Z');
    expect(ago('2026-11-13T11:59:30Z', now)).toBe('just now');
    expect(ago('2026-11-13T11:55:00Z', now)).toBe('5 min ago');
    expect(ago('2026-11-13T09:00:00Z', now)).toBe('3 h ago');
    expect(ago('2026-11-11T12:00:00Z', now)).toBe('2 d ago');
    expect(ago(null, now)).toBe('');
  });

  it('takes only plain group numbers from the address', () => {
    expect(isGroupNumber('1')).toBe(true);
    expect(isGroupNumber('97')).toBe(true);
    expect(isGroupNumber('0')).toBe(false);
    expect(isGroupNumber('07')).toBe(false);
    expect(isGroupNumber('stack')).toBe(false);
  });
});

describe('groups in general', () => {
  it('counts open and total positions as well as decisions', () => {
    expect(countCells('')).toEqual({ total: 0, decided: 0, open: 0, byCell: {} });
    expect(countCells('a.b.')).toMatchObject({ total: 4, decided: 2, open: 2 });
  });

  it('counts any decision character a form uses', () => {
    expect(countCells('1122.3').byCell).toEqual({ '1': 2, '2': 2, '3': 1 });
  });

  it('does not call an empty group done', () => {
    expect(groupState(claimable(1, ''), ME)).toBe('free');
    expect(totalCells([{ cells: '' }]).finished).toBe(0);
  });

  it('says what a person has done in a group that several people share', () => {
    expect(progressState(progress(1, '....'))).toBe('todo');
    expect(progressState(progress(1, '+...'))).toBe('started');
    expect(progressState(progress(1, '++++'))).toBe('done');
  });

  it('ignores the user themselves and colleagues with nothing decided when looking for a free group', () => {
    const groups = [progress(1, '....', { reviewers: [{ id: ME, decided: 2 }, { id: OTHER, decided: 0 }] })];
    expect(continueTarget(groups, ME)).toEqual({ group: 1, kind: 'start' });
  });

  it('finds the first open position from the very start when asked from before it', () => {
    expect(nextUndecided('.s', -1)).toBe(0);
    expect(nextUndecided('', 0)).toBe(-1);
  });

  it('finds nothing to suggest after a group that does not exist when every group is done', () => {
    expect(nextGroupAfter([progress(1, '++')], 9, ME)).toBeNull();
  });
});
