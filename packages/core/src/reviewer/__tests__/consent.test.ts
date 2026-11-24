import { describe, expect, it } from 'vitest';
import { CONSENT_KINDS, CURRENT_CONSENTS, isDraftConsent, missingConsents, type ConsentRecord } from '../consent';

const live = (kind: ConsentRecord['kind'], version = CURRENT_CONSENTS[kind]): ConsentRecord => ({ kind, version, acceptedAt: '2026-11-24T10:00:00Z', withdrawnAt: null });

describe('missingConsents', () => {
  it('asks for every text of someone who accepted nothing', () => {
    expect(missingConsents([])).toEqual([...CONSENT_KINDS]);
  });

  it('asks for nothing once each current text is accepted and not withdrawn', () => {
    expect(missingConsents(CONSENT_KINDS.map((kind) => live(kind)))).toEqual([]);
  });

  it('asks again for a text that was withdrawn, or accepted in an older version', () => {
    const records = [live('terms'), { ...live('privacy'), withdrawnAt: '2026-11-25T10:00:00Z' }, live('demographics', 'draft-0')];
    expect(missingConsents(records)).toEqual(['privacy', 'demographics']);
  });

  it('counts a new acceptance after a withdrawal', () => {
    const records = [live('terms'), live('demographics'), { ...live('privacy'), withdrawnAt: '2026-11-25T10:00:00Z' }, live('privacy')];
    expect(missingConsents(records)).toEqual([]);
  });
});

describe('the texts', () => {
  it('are drafts until the lawyer gives them, and the app says so', () => {
    for (const kind of CONSENT_KINDS) expect(isDraftConsent(CURRENT_CONSENTS[kind])).toBe(true);
    expect(isDraftConsent('2027-01')).toBe(false);
  });
});
