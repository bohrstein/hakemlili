import { describe, expect, it } from 'vitest';
import { logEvent } from '../log';

describe('logEvent', () => {
  it('writes one JSON line with the event and its fields', () => {
    const lines: string[] = [];
    logEvent('media.sign_failed', { connection: 'abc', code: 'credentials_failed', count: 2, ok: false, gone: undefined }, (line) => lines.push(line));
    expect(lines).toEqual(['{"event":"media.sign_failed","connection":"abc","code":"credentials_failed","count":2,"ok":false}']);
  });

  it('drops a value that looks like a link, carries a query or names a bucket host', () => {
    const lines: string[] = [];
    logEvent('x', { a: 'https://example.com/x', b: 'key?X-Amz-Signature=1', c: 'example-bucket.s3.amazonaws.com', d: 'a=b', e: 'x'.repeat(201), f: 'plain' }, (line) => lines.push(line));
    const fields = JSON.parse(lines[0] ?? '{}');
    expect(fields).toEqual({ event: 'x', a: '[dropped]', b: '[dropped]', c: '[dropped]', d: '[dropped]', e: '[dropped]', f: 'plain' });
  });
});
