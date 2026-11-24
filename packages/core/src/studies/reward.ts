/**
 * What a panel study pays (D-046, docs/product/money.md): a fixed reward per task, from the form's estimated time at the
 * hypothesis rate of 3 TL net a minute (D-011), in whole kuruş, rounded up. The reviewer sees it before taking a task;
 * the study freezes it with its spec when published.
 */
import { estimateSeconds } from '../forms/estimate';
import type { FormDefinition } from '../forms/schema';

/** The net rate a reviewer earns, per minute of estimated work. A hypothesis until the pilot (open-questions.md). */
export const REVIEWER_RATE = { perMinuteMinor: 300, currency: 'TRY' } as const;

/** The reward of one task that takes `seconds`, at `perMinuteMinor` kuruş a minute: whole kuruş, never less than one. */
export function rewardPerTask(seconds: number, perMinuteMinor: number = REVIEWER_RATE.perMinuteMinor): number {
  if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isSafeInteger(perMinuteMinor) || perMinuteMinor <= 0) throw new RangeError('A positive time and a whole positive rate.');
  // Integers only: seconds times kuruş a minute, divided by sixty and rounded up, so no kuruş is lost to a float.
  return Math.max(1, Math.ceil((Math.ceil(seconds) * perMinuteMinor) / 60));
}

export type PanelTerms = { estimate: { seconds_per_task: number }; reward: { per_task_minor: number; currency: 'TRY' } };

/** The estimate and reward a panel study with this form freezes. */
export function panelTerms(form: FormDefinition): PanelTerms {
  const seconds = Math.ceil(estimateSeconds(form));
  return { estimate: { seconds_per_task: seconds }, reward: { per_task_minor: rewardPerTask(seconds), currency: REVIEWER_RATE.currency } };
}

const audienceOf = (spec: Record<string, unknown>): unknown =>
  typeof spec.audience === 'object' && spec.audience !== null ? (spec.audience as { kind?: unknown }).kind : 'internal';

/**
 * The spec as it is saved: a panel study carries the estimate and reward of its form, always the current ones; a study
 * open to a public link carries the estimate only (it pays nothing); the team's own study carries neither. The console
 * and the command line both save through this, so a study never pays by an estimate its form has outgrown.
 */
export function withPanelTerms(spec: Record<string, unknown>, form: FormDefinition): Record<string, unknown> {
  const { estimate: _estimate, reward: _reward, ...rest } = spec;
  void _estimate;
  void _reward;
  const kind = audienceOf(spec);
  if (kind === 'panel') return { ...rest, ...panelTerms(form) };
  if (kind === 'link') return { ...rest, estimate: panelTerms(form).estimate };
  return rest;
}
