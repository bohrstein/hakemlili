import { describe, expect, it } from 'vitest';
import { ConnectorError, fromAwsError } from '../errors';

describe('ConnectorError', () => {
  it('has a fixed message per code and no cause', () => {
    const err = new ConnectorError('access_denied');
    expect(err.message).toBe('The bucket refused the request.');
    expect(err.code).toBe('access_denied');
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });

  it('drops a detail that is not a plain token', () => {
    expect(new ConnectorError('upstream_failed', { detail: 'https://x.amazonaws.com/?X-Amz-Signature=abc' }).detail).toBeUndefined();
    expect(new ConnectorError('upstream_failed', { detail: 'SlowDown' }).detail).toBe('SlowDown');
  });
});

describe('fromAwsError', () => {
  const aws = (name: string, status?: number) => Object.assign(new Error('secret-bearing upstream text'), { name, $metadata: { httpStatusCode: status } });

  it.each([
    ['NoSuchKey', undefined, 'not_found'],
    ['NotFound', 404, 'not_found'],
    ['AccessDenied', 403, 'access_denied'],
    ['Forbidden', 403, 'access_denied'],
    ['InvalidRange', 416, 'invalid_range'],
    ['PermanentRedirect', 301, 'wrong_region'],
    ['Unknown', 301, 'wrong_region'],
    ['AuthorizationHeaderMalformed', 400, 'wrong_region'],
    ['SlowDown', 503, 'upstream_failed'],
  ])('maps %s (%s) to %s', (name, status, code) => {
    const mapped = fromAwsError(aws(name, status));
    expect(mapped.code).toBe(code);
    expect(mapped.message).not.toContain('secret-bearing');
  });

  it('maps a thrown non-error to upstream_failed', () => {
    expect(fromAwsError('boom').code).toBe('upstream_failed');
  });
});
