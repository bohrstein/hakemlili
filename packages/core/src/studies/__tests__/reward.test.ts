import { describe, expect, it } from 'vitest';
import { estimateSeconds } from '../../forms/estimate';
import { presetForm } from '../../forms/presets';
import { parseSpec } from '../spec';
import { REVIEWER_RATE, panelTerms, rewardPerTask, withPanelTerms } from '../reward';

const binary = presetForm('binary', { locale: 'tr' });
const BASE = { name: 'Görseller', dataset: 'images', slice: {}, form: { preset: 'binary' } };
const PANEL = { ...BASE, audience: { kind: 'panel', panel: 'izmir' } };

describe('rewardPerTask', () => {
  it('pays 3 TL a minute of estimated work, in whole kuruş, rounded up', () => {
    expect(REVIEWER_RATE).toEqual({ perMinuteMinor: 300, currency: 'TRY' });
    expect(rewardPerTask(30)).toBe(150);
    expect(rewardPerTask(60)).toBe(300);
    expect(rewardPerTask(7)).toBe(35);
    expect(rewardPerTask(1)).toBe(5);
    // A part of a second counts as a whole one.
    expect(rewardPerTask(3.2)).toBe(20);
    expect(rewardPerTask(45, 200)).toBe(150);
  });

  it('never pays less than a kuruş, and refuses what is no time or no rate', () => {
    expect(rewardPerTask(1, 1)).toBe(1);
    for (const [seconds, rate] of [[0, 300], [-5, 300], [Number.NaN, 300], [30, 0], [30, 2.5]] as const) expect(() => rewardPerTask(seconds, rate)).toThrow(RangeError);
  });
});

describe('panelTerms and withPanelTerms', () => {
  it('freeze the form\'s estimate and its reward', () => {
    const seconds = Math.ceil(estimateSeconds(binary));
    expect(panelTerms(binary)).toEqual({ estimate: { seconds_per_task: seconds }, reward: { per_task_minor: rewardPerTask(seconds), currency: 'TRY' } });
  });

  it('write only the estimate on a study open to a link: it pays nothing', () => {
    const link = { ...BASE, audience: { kind: 'link' } };
    expect(withPanelTerms({ ...link, reward: { per_task_minor: 1, currency: 'TRY' } }, binary)).toEqual({ ...link, estimate: panelTerms(binary).estimate });
    expect(parseSpec(withPanelTerms(link, binary)).ok).toBe(true);
    expect(parseSpec({ ...link, reward: { per_task_minor: 5, currency: 'TRY' } }).ok).toBe(false);
  });

  it('write them on a panel study, replacing stale ones, and take them off any other study', () => {
    const filled = withPanelTerms({ ...PANEL, reward: { per_task_minor: 1, currency: 'TRY' } }, binary);
    expect(filled).toEqual({ ...PANEL, ...panelTerms(binary) });
    expect(withPanelTerms({ ...BASE, estimate: { seconds_per_task: 9 }, reward: { per_task_minor: 1, currency: 'TRY' } }, binary)).toEqual(BASE);
    expect(withPanelTerms(BASE, binary)).toEqual(BASE);
    expect(parseSpec(filled).ok).toBe(true);
  });
});

describe('the spec', () => {
  const problems = (input: unknown) => {
    const result = parseSpec(input);
    return result.ok ? [] : result.problems.map((p) => `${p.code}@${p.at}`);
  };

  it('takes a reward and an estimate on a panel study only', () => {
    expect(problems({ ...PANEL, estimate: { seconds_per_task: 30 }, reward: { per_task_minor: 150, currency: 'TRY' } })).toEqual([]);
    expect(problems({ ...BASE, reward: { per_task_minor: 150, currency: 'TRY' } })).toEqual(['bad_value@reward']);
    expect(problems({ ...BASE, estimate: { seconds_per_task: 30 } })).toEqual(['bad_value@estimate']);
    expect(problems({ ...BASE, audience: { kind: 'link' }, estimate: { seconds_per_task: 30 } })).toEqual([]);
  });

  it('takes a reward of whole kuruş up to 1,000 TL, in lira only', () => {
    expect(problems({ ...PANEL, reward: { per_task_minor: 1.5, currency: 'TRY' } })).toEqual(['wrong_type@reward.per_task_minor']);
    expect(problems({ ...PANEL, reward: { per_task_minor: 0, currency: 'TRY' } })).toEqual(['bad_value@reward.per_task_minor']);
    expect(problems({ ...PANEL, reward: { per_task_minor: 100_001, currency: 'TRY' } })).toEqual(['bad_value@reward.per_task_minor']);
    expect(problems({ ...PANEL, reward: { per_task_minor: 150, currency: 'USD' } })).toEqual(['bad_value@reward.currency']);
    expect(problems({ ...PANEL, estimate: { seconds_per_task: 0 } })).toEqual(['bad_value@estimate.seconds_per_task']);
  });
});
