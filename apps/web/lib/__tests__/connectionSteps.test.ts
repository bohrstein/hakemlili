import { describe, expect, it } from 'vitest';
import { SETUP_STEPS, doneSteps, readMarked, stepForFailure, stepViews } from '../connectionSteps';

const s3 = { provider: 's3' as const, roleArn: null, lastCheck: null, marked: [] };
const gcs = { provider: 'gcs' as const, roleArn: null, lastCheck: null, marked: [] };

describe('SETUP_STEPS', () => {
  it('runs the role, CORS and role address for S3, and the grant, marker and CORS for Google Cloud', () => {
    expect(SETUP_STEPS.s3).toEqual(['role', 'cors', 'role_arn']);
    expect(SETUP_STEPS.gcs).toEqual(['grant', 'marker', 'cors']);
  });
});

describe('doneSteps', () => {
  it('has nothing done on a new connection', () => {
    expect([...doneSteps(s3)]).toEqual([]);
    expect([...doneSteps(gcs)]).toEqual([]);
  });

  it('counts what the person marked, and only the steps of this cloud', () => {
    expect([...doneSteps({ ...s3, marked: ['role', 'marker'] })]).toEqual(['role']);
    expect([...doneSteps({ ...gcs, marked: ['grant', 'cors'] })]).toEqual(['grant', 'cors']);
  });

  it('counts a saved role address as its step done, and a marked one (a laptop on SSO has none)', () => {
    expect([...doneSteps({ ...s3, roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' })]).toEqual(['role_arn']);
    expect([...doneSteps({ ...s3, marked: ['role_arn'] })]).toEqual(['role_arn']);
  });

  it('counts what the last check proved', () => {
    const passed = { ok: false, passed: ['credentials', 'list', 'get_object', 'signed_link'] as const };
    expect([...doneSteps({ ...s3, lastCheck: passed })].sort()).toEqual(['role', 'role_arn']);
    expect([...doneSteps({ ...gcs, lastCheck: { ok: false, passed: ['credentials', 'ownership'] as const } })]).toEqual(['marker']);
    expect([...doneSteps({ ...gcs, lastCheck: { ok: false, passed: ['credentials', 'ownership', 'list'] as const } })].sort()).toEqual(['grant', 'marker']);
    expect([...doneSteps({ ...gcs, lastCheck: { ok: false, passed: ['cors'] as const } })]).toEqual(['cors']);
  });

  it('has every step done once a check passed', () => {
    expect([...doneSteps({ ...s3, lastCheck: { ok: true, passed: [] } })]).toEqual(['role', 'cors', 'role_arn']);
    expect([...doneSteps({ ...gcs, lastCheck: { ok: true, passed: [] } })]).toEqual(['grant', 'marker', 'cors']);
  });
});

describe('stepViews', () => {
  it('opens the first step not done, shows those before as done and locks those after', () => {
    expect(stepViews(SETUP_STEPS.s3, new Set())).toEqual({ role: 'active', cors: 'locked', role_arn: 'locked' });
    expect(stepViews(SETUP_STEPS.s3, new Set(['role']))).toEqual({ role: 'done', cors: 'active', role_arn: 'locked' });
    expect(stepViews(SETUP_STEPS.s3, new Set(['role', 'cors', 'role_arn']))).toEqual({ role: 'done', cors: 'done', role_arn: 'done' });
  });

  it('keeps a later step that is already done shown as done', () => {
    expect(stepViews(SETUP_STEPS.s3, new Set(['role_arn']))).toEqual({ role: 'active', cors: 'locked', role_arn: 'done' });
  });
});

describe('stepForFailure', () => {
  it('sends a failure back to the step that fixes it, per cloud', () => {
    expect(stepForFailure('s3', 'trust_or_external_id')).toBe('role');
    expect(stepForFailure('s3', 'credentials_unavailable')).toBe('role_arn');
    expect(stepForFailure('s3', 'list_denied')).toBe('role');
    expect(stepForFailure('s3', 'cors_missing')).toBe('cors');
    expect(stepForFailure('gcs', 'ownership_missing')).toBe('marker');
    expect(stepForFailure('gcs', 'get_denied')).toBe('grant');
    expect(stepForFailure('gcs', 'cors_missing')).toBe('cors');
  });

  it('has no step for what the customer does not fix in the setup', () => {
    expect(stepForFailure('gcs', 'credentials_unavailable')).toBeNull();
    expect(stepForFailure('s3', 'wrong_region')).toBeNull();
    expect(stepForFailure('s3', 'not_configured')).toBeNull();
    expect(stepForFailure('s3', 'upstream_failed')).toBeNull();
  });
});

describe('readMarked', () => {
  it('reads a stored list and drops anything that is not a step', () => {
    expect(readMarked('["role","cors"]')).toEqual(['role', 'cors']);
    expect(readMarked('["role","nope",3]')).toEqual(['role']);
  });

  it('reads nothing from a missing or broken value', () => {
    expect(readMarked(null)).toEqual([]);
    expect(readMarked('{')).toEqual([]);
    expect(readMarked('{"role":true}')).toEqual([]);
  });
});
