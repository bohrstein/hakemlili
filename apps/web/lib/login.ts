/**
 * What the answers of the sign-in service mean for the person at the form. The page must say the same thing whether
 * an address is invited or not (docs/product/surfaces.md, "Sign-in"), so a refusal to open an account reads as "sent".
 */
type AuthFailure = { status?: number; code?: string; name?: string; message?: string } | null | undefined;

const unreachable = (error: NonNullable<AuthFailure>) =>
  error.name === 'AuthRetryableFetchError' || error.status === 0 || (error.status !== undefined && error.status >= 500) || /failed to fetch|network/i.test(error.message ?? '');

/**
 * The sign-up gate (migration 0002) makes Auth answer a new, uninvited address with a server error of this wording.
 * It is a refusal, not an outage, and the client library files both under the same error name.
 */
const refusedSignUp = (error: NonNullable<AuthFailure>) => error.status === 500 && /saving new user/i.test(error.message ?? '');

const tooOften = (error: NonNullable<AuthFailure>) => error.status === 429 || /rate_limit/.test(error.code ?? '');

export type RequestOutcome = 'sent' | 'rate' | 'captcha' | 'unavailable';

/** After asking for a code. Everything that is not a named problem of ours is "sent": the page stays neutral. */
export function requestOutcome(error: AuthFailure): RequestOutcome {
  if (!error) return 'sent';
  if (tooOften(error)) return 'rate';
  if (error.code === 'captcha_failed') return 'captcha';
  if (refusedSignUp(error)) return 'sent';
  if (unreachable(error)) return 'unavailable';
  return 'sent';
}

export type VerifyOutcome = 'ok' | 'badCode' | 'rate' | 'unavailable';

/** After entering a code. */
export function verifyOutcome(error: AuthFailure): VerifyOutcome {
  if (!error) return 'ok';
  if (tooOften(error)) return 'rate';
  if (unreachable(error)) return 'unavailable';
  return 'badCode';
}

/** The address as the database keeps it. */
export const normaliseEmail = (input: string): string => input.trim().toLowerCase();

/** The same shape the database asks of an invitation: something, an at sign, a domain with a dot, no spaces. */
export const looksLikeEmail = (address: string): boolean => address.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address);

export const CODE_LENGTH = 6;
export const onlyDigits = (input: string): string => input.replace(/\D/g, '').slice(0, CODE_LENGTH);
/** Seconds before a new code may be asked for; the service refuses sooner than this anyway. */
export const RESEND_SECONDS = 60;
