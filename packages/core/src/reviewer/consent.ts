/**
 * What a reviewer agrees to before taking a task (D-046): the reviewer agreement, the privacy notice and the explicit
 * consent to process their profile. Each has a version; a new text is a new version, and everyone must accept it again.
 * The texts are drafts until the lawyer's arrive (`plan/open-questions.md`, "Lawyer"); their words are in the apps'
 * catalogs, under the same version. The database knows the current versions too (`private.current_consents()`), and a
 * test keeps the two equal.
 */
export const CONSENT_KINDS = ['terms', 'privacy', 'demographics'] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** The version of each text a person must have accepted to take a task. `draft-` marks a text the lawyer has not given. */
export const CURRENT_CONSENTS: Readonly<Record<ConsentKind, string>> = {
  terms: 'draft-1',
  privacy: 'draft-1',
  demographics: 'draft-1',
};

export const isDraftConsent = (version: string): boolean => version.startsWith('draft-');

export type ConsentRecord = { kind: ConsentKind; version: string; acceptedAt: string; withdrawnAt: string | null };

/** The kinds a person still has to accept: no live acceptance of the current version. */
export function missingConsents(records: readonly ConsentRecord[]): ConsentKind[] {
  return CONSENT_KINDS.filter((kind) => !records.some((record) => record.kind === kind && record.version === CURRENT_CONSENTS[kind] && record.withdrawnAt === null));
}
