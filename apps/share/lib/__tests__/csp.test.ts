import { describe, expect, it } from 'vitest';
import { bucketOrigins, PAGE_CSP, reportCsp } from '../csp';

const HASH = `sha256-${'A'.repeat(43)}=`;
const directives = (csp: string) => Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

describe('reportCsp', () => {
  it('runs the report in an opaque origin: scripts allowed, this origin\'s cookies and storage not', () => {
    const csp = directives(reportCsp({ scriptHashes: [HASH], self: 'https://share.example', buckets: [] }));
    expect(csp.sandbox).toEqual(['allow-scripts']);
    expect(csp.sandbox).not.toContain('allow-same-origin');
    expect(csp['connect-src']).toEqual(["'none'"]);
    expect(csp['form-action']).toEqual(["'none'"]);
    expect(csp['frame-ancestors']).toEqual(["'none'"]);
    expect(csp['default-src']).toEqual(["'none'"]);
  });

  it('runs only the report\'s own scripts, and none when it has none or a hash is not a hash', () => {
    expect(directives(reportCsp({ scriptHashes: [HASH], self: 'https://share.example', buckets: [] }))['script-src']).toEqual([`'${HASH}'`]);
    expect(directives(reportCsp({ scriptHashes: [], self: 'https://share.example', buckets: [] }))['script-src']).toEqual(["'none'"]);
    expect(directives(reportCsp({ scriptHashes: ["'unsafe-inline'", 'sha256-x; connect-src *'], self: 'https://share.example', buckets: [] }))['script-src']).toEqual(["'none'"]);
  });

  it('loads pictures and media from this origin and the report\'s buckets only', () => {
    const csp = directives(reportCsp({ scriptHashes: [], self: 'https://share.example', buckets: [{ bucket: 'example-bucket', region: 'eu-central-1' }] }));
    expect(csp['media-src']).toEqual(["'self'", 'https://share.example', 'blob:', 'https://example-bucket.s3.eu-central-1.amazonaws.com', 'https://s3.eu-central-1.amazonaws.com']);
    expect(csp['img-src']).toContain('https://example-bucket.s3.eu-central-1.amazonaws.com');
  });

  it('adds nothing a setting or a row could smuggle in', () => {
    const csp = reportCsp({ scriptHashes: [], self: "https://share.example; script-src 'unsafe-inline'", buckets: [{ bucket: 'x; script-src *', region: 'eu-central-1' }, { bucket: 'ok-bucket', region: 'eu central' }] });
    expect(csp).not.toContain('unsafe-inline\'; ');
    expect(csp.match(/script-src/g)).toHaveLength(1);
    expect(bucketOrigins([{ bucket: 'x; script-src *', region: 'eu-central-1' }])).toEqual([]);
  });

  it('names Google Cloud Storage\'s one host for its buckets, whatever the bucket is called (D-041)', () => {
    expect(bucketOrigins([{ provider: 'gcs', bucket: 'example_renders', region: null }, { provider: 'gcs', bucket: 'other_renders', region: null }])).toEqual(['https://storage.googleapis.com']);
    expect(bucketOrigins([{ provider: 'gcs', bucket: 'x; script-src *', region: null }])).toEqual(['https://storage.googleapis.com']);
    expect(bucketOrigins([{ provider: 's3', bucket: 'example-bucket', region: null }])).toEqual([]);
    const csp = directives(reportCsp({ scriptHashes: [HASH], self: 'https://share.example', buckets: [{ provider: 'gcs', bucket: 'example_renders', region: null }] }));
    expect(csp['media-src']).toContain('https://storage.googleapis.com');
    expect(csp['connect-src']).toEqual(["'none'"]);
  });
});

describe('PAGE_CSP', () => {
  it('lets the neutral pages run nothing and load nothing', () => {
    const csp = directives(PAGE_CSP);
    expect(csp['default-src']).toEqual(["'none'"]);
    expect(csp.sandbox).toEqual([]);
    expect(PAGE_CSP).not.toContain('script-src');
  });
});
