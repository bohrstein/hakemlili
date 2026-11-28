import type { CheckFailure, ConnectionCheckName, StorageProvider } from '@hakemli/core';

/**
 * The connection page's setup, one step at a time (D-050): the steps the customer's developer takes in their own cloud,
 * in order. Hakemli cannot see a step done until the check runs, so a step counts as done when the person says so
 * ("Yaptım, devam", kept in their browser), when what it makes is saved here (the role address), or when the last check
 * got past what it sets up.
 */
export type SetupStep = 'role' | 'cors' | 'role_arn' | 'grant' | 'marker';

export const SETUP_STEPS: Record<StorageProvider, readonly SetupStep[]> = {
  s3: ['role', 'cors', 'role_arn'],
  gcs: ['grant', 'marker', 'cors'],
};

/** The check steps that prove a setup step was done, per cloud. */
const PROVEN_BY: Record<StorageProvider, Partial<Record<ConnectionCheckName, readonly SetupStep[]>>> = {
  // Assuming the role needs the role and its address; listing the folder needs the role's permissions.
  s3: { credentials: ['role', 'role_arn'], list: ['role'], cors: ['cors'] },
  // Our reader account works without the customer; listing needs their grant, and the marker is a step of its own.
  gcs: { ownership: ['marker'], list: ['grant'], cors: ['cors'] },
};

export type StepInput = {
  provider: StorageProvider;
  roleArn: string | null;
  lastCheck: { ok: boolean; passed: readonly ConnectionCheckName[] } | null;
  marked: readonly SetupStep[];
};

export function doneSteps({ provider, roleArn, lastCheck, marked }: StepInput): Set<SetupStep> {
  const order = SETUP_STEPS[provider];
  if (lastCheck?.ok) return new Set(order);
  const done = new Set<SetupStep>();
  // The role address may be marked too: a laptop reading through its own SSO login needs none, and a missing one is
  // what the check then names, with a link back to its step.
  for (const step of marked) if (order.includes(step)) done.add(step);
  if (provider === 's3' && roleArn) done.add('role_arn');
  for (const check of lastCheck?.passed ?? []) for (const step of PROVEN_BY[provider][check] ?? []) done.add(step);
  // In the order of the steps, whatever order they were found in.
  return new Set(order.filter((step) => done.has(step)));
}

export type StepView = 'done' | 'active' | 'locked';

/** The first step not done is the one open; those after it wait for it, unless they are already done. */
export function stepViews(order: readonly SetupStep[], done: ReadonlySet<SetupStep>): Partial<Record<SetupStep, StepView>> {
  const active = order.find((step) => !done.has(step));
  const views: Partial<Record<SetupStep, StepView>> = {};
  let reached = false;
  for (const step of order) {
    if (step === active) {
      views[step] = 'active';
      reached = true;
    } else views[step] = done.has(step) ? 'done' : reached ? 'locked' : 'active';
  }
  return views;
}

const FIXED_IN: Record<StorageProvider, Partial<Record<CheckFailure, SetupStep>>> = {
  s3: { trust_or_external_id: 'role', credentials_unavailable: 'role_arn', list_denied: 'role', get_denied: 'role', cors_missing: 'cors' },
  gcs: { ownership_missing: 'marker', list_denied: 'grant', get_denied: 'grant', cors_missing: 'cors' },
};

/** The setup step whose command fixes a failed check, or null when the fix is elsewhere. */
export function stepForFailure(provider: StorageProvider, code: CheckFailure): SetupStep | null {
  return FIXED_IN[provider][code] ?? null;
}

const ALL_STEPS = new Set<string>([...SETUP_STEPS.s3, ...SETUP_STEPS.gcs]);

/** The steps a browser kept for a connection; anything else in the stored value is ignored. */
export function readMarked(stored: string | null): SetupStep[] {
  if (stored === null) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value) ? value.filter((step): step is SetupStep => typeof step === 'string' && ALL_STEPS.has(step)) : [];
  } catch {
    return [];
  }
}

/** Where a browser keeps the steps a person marked for one connection. Not shared: another person sees their own. */
export const markedKey = (connectionId: string) => `hakemli.connection-steps.${connectionId}`;
