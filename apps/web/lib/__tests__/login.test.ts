import { describe, expect, it } from 'vitest';
import { looksLikeEmail, normaliseEmail, onlyDigits, requestOutcome, verifyOutcome } from '../login';

describe('requestOutcome', () => {
  it('reads no error as sent', () => {
    expect(requestOutcome(null)).toBe('sent');
  });

  it('stays neutral when the service refuses to open an account: the page must not say who is invited', () => {
    // What the client library hands us when the sign-up gate refuses: a "retryable" error carrying Auth's sentence.
    expect(requestOutcome({ name: 'AuthRetryableFetchError', status: 500, message: 'Database error saving new user' })).toBe('sent');
    expect(requestOutcome({ status: 422, code: 'signup_disabled', message: 'Signups not allowed for this instance' })).toBe('sent');
    expect(requestOutcome({ status: 400, code: 'email_address_invalid' })).toBe('sent');
  });

  it('names the problems that are ours to tell', () => {
    expect(requestOutcome({ status: 429, code: 'over_email_send_rate_limit' })).toBe('rate');
    expect(requestOutcome({ status: 400, code: 'over_request_rate_limit' })).toBe('rate');
    expect(requestOutcome({ status: 400, code: 'captcha_failed' })).toBe('captcha');
  });

  it('says the service is unreachable when the request never got an answer', () => {
    expect(requestOutcome({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' })).toBe('unavailable');
    expect(requestOutcome({ status: 503 })).toBe('unavailable');
    expect(requestOutcome({ name: 'AuthRetryableFetchError', status: 500, message: 'HTTP 500' })).toBe('unavailable');
    expect(requestOutcome({ name: 'AuthRetryableFetchError', status: 500, message: 'Database error finding user' })).toBe('unavailable');
    expect(requestOutcome({ message: 'NetworkError when attempting to fetch resource.' })).toBe('unavailable');
  });
});

describe('verifyOutcome', () => {
  it('signs in on no error', () => {
    expect(verifyOutcome(null)).toBe('ok');
  });

  it('reads a refused code as wrong or expired, whatever the reason', () => {
    expect(verifyOutcome({ status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' })).toBe('badCode');
    expect(verifyOutcome({ status: 400, code: 'validation_failed' })).toBe('badCode');
  });

  it('names rate limits and an unreachable service', () => {
    expect(verifyOutcome({ status: 429 })).toBe('rate');
    expect(verifyOutcome({ name: 'AuthRetryableFetchError', status: 0 })).toBe('unavailable');
  });
});

describe('the address and the code', () => {
  it('keeps an address as the database does: trimmed and lower case', () => {
    expect(normaliseEmail('  Ayse@Example.COM ')).toBe('ayse@example.com');
  });

  it('knows the shape of an address', () => {
    for (const address of ['a@b.co', 'first.last+tag@sub.example.com']) expect(looksLikeEmail(address)).toBe(true);
    for (const address of ['', 'a', 'a@b', '@b.co', 'a@', 'a b@c.co', 'a@b .co', `${'a'.repeat(250)}@b.co`]) expect(looksLikeEmail(address)).toBe(false);
  });

  it('keeps six digits of whatever was typed or pasted', () => {
    expect(onlyDigits('12 34-56')).toBe('123456');
    expect(onlyDigits('code: 987654321')).toBe('987654');
    expect(onlyDigits('abc')).toBe('');
  });
});
